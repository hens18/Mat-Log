// Locks in the security- and cost-critical settings of the AWS stack.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { MatLogStack, type DatabaseKind } from '../lib/mat-log-stack';

// Stand-in for the downloaded PostgREST binary; the tests only need a folder to package.
const assetDir = mkdtempSync(join(tmpdir(), 'postgrest-asset-'));
mkdirSync(assetDir, { recursive: true });
writeFileSync(join(assetDir, 'index.mjs'), 'export const handler = () => {};');
writeFileSync(join(assetDir, 'postgrest'), 'binary');
// Stand-in for the web build.
const webDir = mkdtempSync(join(tmpdir(), 'web-build-'));
writeFileSync(join(webDir, 'index.html'), '<!doctype html>');

function synth(
  alertEmail?: string,
  database: DatabaseKind = 'rds',
  domainName?: string,
  sesEmail = false,
) {
  const app = new App({
    context: {
      'availability-zones:account=123456789012:region=us-east-1': ['us-east-1a', 'us-east-1b'],
      'hosted-zone:account=123456789012:domainName=matlog.app:region=us-east-1': {
        Id: '/hostedzone/Z0123456789TEST',
        Name: 'matlog.app.',
      },
    },
  });
  const stack = new MatLogStack(app, 'Test', {
    env: { account: '123456789012', region: 'us-east-1' },
    postgrestAssetDir: assetDir,
    database,
    alertEmail,
    webDir,
    domainName,
    sesEmail,
    usdaApiKey: 'test-usda-key',
  });
  return Template.fromStack(stack);
}

describe('MatLogStack', () => {
  const template = synth('coach@example.com');

  it('keeps the database private, encrypted, backed up, and protected', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', {
      PubliclyAccessible: false,
      StorageEncrypted: true,
      BackupRetentionPeriod: 7,
      // Free-tier shape: db.t4g.micro, single AZ, 20 GB.
      DBInstanceClass: 'db.t4g.micro',
      MultiAZ: false,
      AllocatedStorage: '20',
      Engine: 'postgres',
    });
    template.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Snapshot' });
  });

  it('only lets PostgREST and the migration Lambda reach the database', () => {
    const rules = template.findResources('AWS::EC2::SecurityGroupIngress', {
      Properties: { FromPort: 5432 },
    });
    if (Object.keys(rules).length !== 2)
      throw new Error(`Expected 2 rules on 5432, got ${Object.keys(rules).length}`);
    template.resourcePropertiesCountIs(
      'AWS::EC2::SecurityGroup',
      { SecurityGroupIngress: Match.arrayWith([Match.objectLike({ CidrIp: '0.0.0.0/0' })]) },
      0,
    );
  });

  it('has nothing that bills by the hour except the database (cost)', () => {
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 0);
    template.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
    template.resourceCountIs('AWS::EC2::EIP', 0);
    template.resourceCountIs('AWS::ECS::Service', 0);
    template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 0);
  });

  it('configures Cognito sign-in to match the app', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      Policies: { PasswordPolicy: Match.objectLike({ MinimumLength: 8, RequireNumbers: true }) },
      UsernameAttributes: ['email'],
      AutoVerifiedAttributes: ['email'],
      LambdaConfig: Match.objectLike({ PreTokenGeneration: Match.anyValue() }),
    });
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      GenerateSecret: false,
      ExplicitAuthFlows: Match.arrayWith(['ALLOW_USER_PASSWORD_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH']),
      PreventUserExistenceErrors: 'ENABLED',
      EnableTokenRevocation: true,
    });
  });

  it('runs PostgREST in a VPC Lambda with token verification and no public schema docs', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Handler: 'index.handler',
      Runtime: 'nodejs22.x',
      Architectures: ['x86_64'],
      VpcConfig: Match.anyValue(),
      Environment: {
        Variables: Match.objectLike({
          PGRST_DB_ANON_ROLE: 'anon',
          PGRST_OPENAPI_MODE: 'disabled',
          PGRST_JWT_AUD: Match.anyValue(),
          PGRST_JWT_SECRET: Match.anyValue(),
          PGRST_DB_URI: Match.anyValue(),
        }),
      },
    });
  });

  it('migrates through a VPC Lambda fed by one outside the VPC', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          MASTER_SECRET_ARN: Match.anyValue(),
          RUNNER_FUNCTION_NAME: Match.anyValue(),
          SQL_HASH: Match.stringLikeRegexp('^[0-9a-f]{16}$'),
        }),
      },
    });
    template.resourceCountIs('Custom::Trigger', 1);
  });

  it('can use Aurora Serverless v2 that pauses itself instead', () => {
    const aurora = synth(undefined, 'aurora');
    aurora.resourceCountIs('AWS::RDS::DBInstance', 1);
    aurora.hasResourceProperties('AWS::RDS::DBCluster', {
      Engine: 'aurora-postgresql',
      StorageEncrypted: true,
      ServerlessV2ScalingConfiguration: Match.objectLike({ MinCapacity: 0, MaxCapacity: 1 }),
    });
    aurora.hasResourceProperties('AWS::RDS::DBInstance', { DBInstanceClass: 'db.serverless' });
  });

  it('throttles the API and routes /rest/v1 to PostgREST', () => {
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      DefaultRouteSettings: { ThrottlingRateLimit: 50, ThrottlingBurstLimit: 100 },
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'ANY /rest/v1/{proxy+}',
    });
  });

  it('adds a budget alert only when an email is given', () => {
    template.resourceCountIs('AWS::Budgets::Budget', 1);
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 50, Unit: 'USD' }, TimeUnit: 'MONTHLY' }),
      NotificationsWithSubscribers: [
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 50 }),
        }),
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 80 }),
        }),
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 100 }),
        }),
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'FORECASTED', Threshold: 100 }),
        }),
      ],
    });
    synth().resourceCountIs('AWS::Budgets::Budget', 0);
  });

  it('serves the web app from a private bucket through CloudFront only', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultRootObject: 'index.html',
        PriceClass: 'PriceClass_100',
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
        CustomErrorResponses: Match.arrayWith([
          Match.objectLike({ ErrorCode: 404, ResponseCode: 200, ResponsePagePath: '/index.html' }),
        ]),
      }),
    });
    template.hasOutput('WebUrl', {});
  });

  it('serves a custom domain over HTTPS when one is given', () => {
    const withDomain = synth(undefined, 'rds', 'matlog.app');
    withDomain.hasResourceProperties('AWS::CertificateManager::Certificate', {
      DomainName: 'matlog.app',
      SubjectAlternativeNames: ['www.matlog.app'],
      ValidationMethod: 'DNS',
    });
    withDomain.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({ Aliases: ['matlog.app', 'www.matlog.app'] }),
    });
    // A and AAAA for the apex and www., 3 DKIM records for SES, and DMARC.
    withDomain.resourceCountIs('AWS::Route53::RecordSet', 8);
    withDomain.resourceCountIs('AWS::SES::EmailIdentity', 1);
    withDomain.hasOutput('WebUrl', { Value: 'https://matlog.app' });
    // Without a domain there's no certificate or DNS to manage.
    template.resourceCountIs('AWS::CertificateManager::Certificate', 0);
  });

  it('sends sign-up email through SES only when asked, and needs the domain for it', () => {
    // Default: Cognito's own sender, so a sandboxed SES account can't break sign-up.
    const domainOnly = synth(undefined, 'rds', 'matlog.app');
    domainOnly.hasResourceProperties('AWS::Cognito::UserPool', {
      EmailConfiguration: Match.absent(),
    });
    const withSes = synth(undefined, 'rds', 'matlog.app', true);
    withSes.hasResourceProperties('AWS::Cognito::UserPool', {
      EmailConfiguration: Match.objectLike({
        EmailSendingAccount: 'DEVELOPER',
        From: 'Mat Log <no-reply@matlog.app>',
      }),
    });
    assert.throws(() => synth(undefined, 'rds', undefined, true), /needs your domain/);
  });

  it('refuses under-13 sign-ups with a pre-sign-up trigger', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      LambdaConfig: Match.objectLike({
        PreSignUp: Match.anyValue(),
        PreTokenGeneration: Match.anyValue(),
      }),
    });
  });

  it('emails the owner on each new sign-up, only when an alert email is set', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      LambdaConfig: Match.objectLike({ PostConfirmation: Match.anyValue() }),
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { TOPIC_ARN: { Ref: Match.stringLikeRegexp('^AlertTopic') } } },
    });
    const quiet = synth();
    const pool = Object.values(quiet.findResources('AWS::Cognito::UserPool'))[0];
    assert.ok(!JSON.stringify(pool).includes('PostConfirmation'));
    quiet.resourceCountIs('AWS::SNS::Topic', 0);
  });

  it('serves food search to signed-in users only, keeping the USDA key on the server', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { USDA_API_KEY: 'test-usda-key' } },
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'GET /food/search',
      AuthorizationType: 'JWT',
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'OPTIONS /food/search',
      AuthorizationType: 'NONE',
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      AuthorizerType: 'JWT',
      JwtConfiguration: Match.objectLike({ Audience: Match.anyValue() }),
    });
  });

  it('emails alerts when the API or its Lambdas fail, within the free alarm allowance', () => {
    template.resourceCountIs('AWS::CloudWatch::Alarm', 3);
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: '5xx',
      Namespace: 'AWS/ApiGateway',
      Threshold: 5,
      AlarmActions: Match.anyValue(),
    });
    template.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email',
      Endpoint: 'coach@example.com',
    });
    // The pre-sign-up trigger refuses under-13s by throwing, so it must not page anyone.
    const alarms = Object.values(template.findResources('AWS::CloudWatch::Alarm'));
    assert.ok(alarms.every((a) => !JSON.stringify(a).includes('PreSignUp')));
  });
});
