// Mat Log on AWS. Everything the app needs, in one stack:
//
//   App ──HTTPS──▶ API Gateway (HTTP API) ──▶ PostgREST in Lambda ──▶ PostgreSQL (RDS or Aurora)
//    │                                          ▲ verifies Cognito tokens (JWKS)
//    └──HTTPS──▶ Cognito (sign up, sign in, reset) ┘
//
//   Browser ──HTTPS──▶ CloudFront ──▶ private S3 bucket (the web build of the app)
//
// The database keeps every privacy rule from supabase/migrations, applied on
// each deploy. Built to cost close to nothing: the API only runs per request
// (Lambda), there's no NAT gateway, load balancer, VPC endpoint, or public IP,
// and the database is either a free-tier db.t4g.micro or Aurora Serverless v2
// that pauses itself when idle.

import { join } from 'node:path';

import {
  CfnOutput,
  CustomResource,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_apigatewayv2 as apigw,
  aws_apigatewayv2_authorizers as authorizers,
  aws_apigatewayv2_integrations as integrations,
  aws_budgets as budgets,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as cwActions,
  aws_certificatemanager as acm,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_cognito as cognito,
  aws_ec2 as ec2,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_logs as logs,
  aws_rds as rds,
  aws_route53 as route53,
  aws_route53_targets as targets,
  aws_s3 as s3,
  aws_ses as ses,
  aws_s3_deployment as s3deploy,
  aws_secretsmanager as secretsmanager,
  aws_sns as sns,
  aws_sns_subscriptions as subscriptions,
  custom_resources as cr,
  triggers,
} from 'aws-cdk-lib';
import type { Construct } from 'constructs';

import { writeSqlBundle } from './sql-bundle';

const DB_NAME = 'matlog';

export type DatabaseKind = 'rds' | 'aurora';

export type MatLogStackProps = StackProps & {
  /** Folder with the PostgREST binary and lambda/postgrest/index.mjs (see postgrest-asset.ts). */
  postgrestAssetDir: string;
  /**
   * 'rds': an always-on db.t4g.micro (free for 12 months on the AWS free tier).
   * 'aurora': Aurora Serverless v2 that pauses after 5 idle minutes (pennies, but
   * the first request after a pause waits about 15 seconds).
   */
  database?: DatabaseKind;
  /** Email for the monthly budget alert. Optional. */
  alertEmail?: string;
  /** Monthly budget in USD for the alert. */
  monthlyBudgetUsd?: number;
  /** Folder with the web build (`expo export --platform web`). Hosts it on CloudFront when set. */
  webDir?: string;
  /**
   * Your own domain for the web app, like "matlog.app". Needs a Route 53 hosted
   * zone for it (registering the domain in Route 53 creates one). The site is
   * served at the domain and at www., with a free HTTPS certificate.
   */
  domainName?: string;
  /**
   * Send sign-up and password-reset emails through Amazon SES from the domain
   * instead of Cognito's built-in sender (50 a day). Turn on only after AWS
   * approves SES production access: in the SES sandbox, codes to new users fail.
   */
  sesEmail?: boolean;
  /** USDA FoodData Central key for food search. Without one, USDA's tiny shared DEMO_KEY is used. */
  usdaApiKey?: string;
};

export class MatLogStack extends Stack {
  constructor(scope: Construct, id: string, props: MatLogStackProps) {
    super(scope, id, props);
    const repoRoot = join(__dirname, '..', '..');
    const lambdaDir = join(__dirname, '..', 'lambda');

    // -------------------------------------------------------------------
    // Network: the database and the Lambdas that talk to it live in isolated
    // subnets with no internet route at all. (The empty public subnets cost
    // nothing; they're kept so the database never has to be replaced.)
    // -------------------------------------------------------------------
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });
    const isolated = { subnetType: ec2.SubnetType.PRIVATE_ISOLATED };
    const logGroup = (id: string) =>
      new logs.LogGroup(this, id, {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      });

    // Description kept from the first deploy: changing it would force AWS to replace the group.
    const apiSg = new ec2.SecurityGroup(this, 'ApiSg', { vpc, description: 'PostgREST tasks' });
    const migrateSg = new ec2.SecurityGroup(this, 'MigrateSg', {
      vpc,
      description: 'Migration Lambda',
    });
    const dbSg = new ec2.SecurityGroup(this, 'DbSg', {
      vpc,
      description: 'RDS PostgreSQL',
      allowAllOutbound: false,
    });
    dbSg.addIngressRule(apiSg, ec2.Port.tcp(5432), 'PostgREST');
    dbSg.addIngressRule(migrateSg, ec2.Port.tcp(5432), 'Migrations');

    // -------------------------------------------------------------------
    // Database
    // -------------------------------------------------------------------
    const databaseKind: DatabaseKind = props.database ?? 'rds';
    let dbHost: string;
    let dbPort: string;
    let dbSecret: secretsmanager.ISecret;
    let dbConstruct: Construct;

    if (databaseKind === 'aurora') {
      const cluster = new rds.DatabaseCluster(this, 'AuroraDatabase', {
        engine: rds.DatabaseClusterEngine.auroraPostgres({
          version: rds.AuroraPostgresEngineVersion.VER_16_6,
        }),
        writer: rds.ClusterInstance.serverlessV2('writer'),
        // 0 ACU means it pauses itself after the idle period below and costs nothing but storage.
        serverlessV2MinCapacity: 0,
        serverlessV2MaxCapacity: 1,
        serverlessV2AutoPauseDuration: Duration.minutes(5),
        vpc,
        vpcSubnets: isolated,
        securityGroups: [dbSg],
        defaultDatabaseName: DB_NAME,
        credentials: rds.Credentials.fromGeneratedSecret('master'),
        storageEncrypted: true,
        backup: { retention: Duration.days(7) },
        removalPolicy: RemovalPolicy.SNAPSHOT,
      });
      dbHost = cluster.clusterEndpoint.hostname;
      dbPort = String(cluster.clusterEndpoint.port);
      dbSecret = cluster.secret!;
      dbConstruct = cluster;
    } else {
      const instance = new rds.DatabaseInstance(this, 'Database', {
        engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
        instanceType: ec2.InstanceType.of(
          ec2.InstanceClass.BURSTABLE4_GRAVITON,
          ec2.InstanceSize.MICRO,
        ),
        vpc,
        vpcSubnets: isolated,
        securityGroups: [dbSg],
        databaseName: DB_NAME,
        credentials: rds.Credentials.fromGeneratedSecret('master'),
        // 20 GB is the free-tier storage allowance. (Unchanged from the first deploy, so
        // updating the stack never has to modify the existing database's storage.)
        allocatedStorage: 20,
        maxAllocatedStorage: 50,
        storageType: rds.StorageType.GP3,
        storageEncrypted: true,
        multiAz: false,
        publiclyAccessible: false,
        backupRetention: Duration.days(7),
        // Off so switching to Aurora later doesn't get stuck; a final snapshot is still kept.
        deletionProtection: false,
        removalPolicy: RemovalPolicy.SNAPSHOT,
      });
      dbHost = instance.dbInstanceEndpointAddress;
      dbPort = instance.dbInstanceEndpointPort;
      dbSecret = instance.secret!;
      dbConstruct = instance;
    }

    // PostgREST logs in as "authenticator" with this password.
    const authenticatorSecret = new secretsmanager.Secret(this, 'AuthenticatorPassword', {
      description: 'Password for the PostgREST authenticator database role',
      generateSecretString: { excludePunctuation: true, passwordLength: 40 },
    });

    // -------------------------------------------------------------------
    // Migrations: applied on every deploy, after the database exists.
    // -------------------------------------------------------------------
    const sqlHash = writeSqlBundle(repoRoot);
    const migrateFn = new nodejs.NodejsFunction(this, 'MigrateFunction', {
      entry: join(lambdaDir, 'migrate', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: Duration.minutes(5),
      memorySize: 512,
      vpc,
      vpcSubnets: isolated,
      securityGroups: [migrateSg],
      logGroup: logGroup('MigrateLogs'),
      bundling: { externalModules: ['@aws-sdk/*', 'pg-native'] },
    });
    // Outside the VPC, so it can read the secrets without a paid VPC endpoint.
    const migrateStartFn = new nodejs.NodejsFunction(this, 'MigrateStartFunction', {
      entry: join(lambdaDir, 'migrate-start', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: Duration.minutes(6),
      environment: {
        MASTER_SECRET_ARN: dbSecret.secretArn,
        AUTHENTICATOR_SECRET_ARN: authenticatorSecret.secretArn,
        RUNNER_FUNCTION_NAME: migrateFn.functionName,
        // Changes whenever the SQL does, which makes the trigger run again.
        SQL_HASH: sqlHash,
      },
      logGroup: logGroup('MigrateStartLogs'),
      bundling: { externalModules: ['@aws-sdk/*'] },
    });
    dbSecret.grantRead(migrateStartFn);
    authenticatorSecret.grantRead(migrateStartFn);
    migrateFn.grantInvoke(migrateStartFn);
    const migrate = new triggers.Trigger(this, 'RunMigrations', {
      handler: migrateStartFn,
      executeOnHandlerChange: true,
      timeout: Duration.minutes(6),
    });
    migrate.executeAfter(dbConstruct);

    // -------------------------------------------------------------------
    // Your domain (optional): its Route 53 zone, used for the web app's address
    // and for sending email from it.
    // -------------------------------------------------------------------
    if (props.sesEmail && !props.domainName) {
      throw new Error('Sending email through SES needs your domain (-c domain=...).');
    }
    if (props.domainName && this.region !== 'us-east-1') {
      throw new Error(
        'A custom domain needs the stack in us-east-1, where CloudFront certificates live.',
      );
    }
    const zone = props.domainName
      ? route53.HostedZone.fromLookup(this, 'WebZone', { domainName: props.domainName })
      : undefined;
    if (zone) {
      // Lets SES send as the domain: DKIM records prove its mail is genuine.
      new ses.EmailIdentity(this, 'EmailIdentity', {
        identity: ses.Identity.publicHostedZone(zone),
      });
      // Tells inboxes to report spoofed mail rather than act on it yet.
      new route53.TxtRecord(this, 'DmarcRecord', {
        zone,
        recordName: '_dmarc',
        values: ['v=DMARC1; p=none;'],
      });
    }

    // -------------------------------------------------------------------
    // Sign-in: Cognito user pool with email + password.
    // -------------------------------------------------------------------
    const preTokenFn = new nodejs.NodejsFunction(this, 'PreTokenFunction', {
      entry: join(lambdaDir, 'pre-token', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      logGroup: logGroup('PreTokenLogs'),
    });

    // Refuses sign-ups from anyone under 13 (see lambda/pre-signup).
    const preSignUpFn = new nodejs.NodejsFunction(this, 'PreSignUpFunction', {
      entry: join(lambdaDir, 'pre-signup', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      logGroup: logGroup('PreSignUpLogs'),
    });

    // Alarms, the budget and new sign-ups email this address (see props.alertEmail).
    const alertTopic = props.alertEmail
      ? new sns.Topic(this, 'AlertTopic', { displayName: 'Mat Log alerts' })
      : undefined;
    if (alertTopic && props.alertEmail) {
      alertTopic.addSubscription(new subscriptions.EmailSubscription(props.alertEmail));
    }

    // Emails the owner when someone finishes signing up (see lambda/post-confirmation).
    let postConfirmationFn: lambda.IFunction | undefined;
    if (alertTopic) {
      const fn = new nodejs.NodejsFunction(this, 'PostConfirmationFunction', {
        entry: join(lambdaDir, 'post-confirmation', 'index.ts'),
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        logGroup: logGroup('PostConfirmationLogs'),
        environment: { TOPIC_ARN: alertTopic.topicArn },
      });
      alertTopic.grantPublish(fn);
      postConfirmationFn = fn;
    }

    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'mat-log-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      // Matches the app's check: 8+ characters with a number (and a letter, checked in the app).
      passwordPolicy: {
        minLength: 8,
        requireDigits: true,
        requireLowercase: false,
        requireUppercase: false,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      featurePlan: cognito.FeaturePlan.LITE,
      // The app sends Cognito's standard birthdate attribute at sign-up. Don't list it
      // under standardAttributes: changing that schema would replace the pool and
      // delete every account.
      lambdaTriggers: {
        preTokenGeneration: preTokenFn,
        preSignUp: preSignUpFn,
        postConfirmation: postConfirmationFn,
      },
      userVerification: {
        emailSubject: 'Your Mat Log code',
        emailBody: 'Your Mat Log confirmation code is {####}',
        emailStyle: cognito.VerificationEmailStyle.CODE,
      },
      // Cognito's own sender allows only 50 emails a day. SES (once AWS approves the
      // account for production sending) has no practical limit and sends from the domain.
      ...(props.sesEmail && props.domainName
        ? {
            email: cognito.UserPoolEmail.withSES({
              fromEmail: `no-reply@${props.domainName}`,
              fromName: 'Mat Log',
              sesVerifiedDomain: props.domainName,
              sesRegion: this.region,
            }),
          }
        : {}),
      // Never lose accounts by accident.
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const appClient = userPool.addClient('AppClient', {
      userPoolClientName: 'mat-log-app',
      generateSecret: false,
      authFlows: { userPassword: true },
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });

    // PostgREST verifies tokens against the pool's public keys, fetched once at deploy.
    const jwksFn = new nodejs.NodejsFunction(this, 'JwksFunction', {
      entry: join(lambdaDir, 'jwks', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: Duration.seconds(30),
      logGroup: logGroup('JwksLogs'),
    });
    const jwks = new CustomResource(this, 'UserPoolJwks', {
      serviceToken: new cr.Provider(this, 'JwksProvider', {
        onEventHandler: jwksFn,
        logGroup: logGroup('JwksProviderLogs'),
      }).serviceToken,
      properties: {
        JwksUrl: `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}/.well-known/jwks.json`,
      },
    });

    // -------------------------------------------------------------------
    // API: PostgREST running inside Lambda, behind API Gateway.
    // -------------------------------------------------------------------
    const postgrestFn = new lambda.Function(this, 'PostgrestFunction', {
      code: lambda.Code.fromAsset(props.postgrestAssetDir),
      handler: 'index.handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      // The official static PostgREST build is x86-64.
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(29),
      vpc,
      vpcSubnets: isolated,
      securityGroups: [apiSg],
      logGroup: logGroup('PostgrestLogs'),
      environment: {
        // RDS requires TLS.
        PGRST_DB_URI: `postgres://authenticator@${dbHost}:${dbPort}/${DB_NAME}?sslmode=require`,
        // Inside the isolated subnets the function can't reach Secrets Manager, so the
        // password is resolved at deploy time. The authenticator role can only act
        // as anon or a verified user, under row-level security.
        PGPASSWORD: authenticatorSecret.secretValue.unsafeUnwrap(),
        PGRST_DB_SCHEMAS: 'public',
        PGRST_DB_ANON_ROLE: 'anon',
        PGRST_JWT_SECRET: jwks.getAttString('Jwks'),
        PGRST_JWT_AUD: appClient.userPoolClientId,
        // Don't publish the schema to anyone who asks.
        PGRST_OPENAPI_MODE: 'disabled',
        // Each Lambda instance handles one request at a time.
        PGRST_DB_POOL: '2',
        PGRST_DB_POOL_ACQUISITION_TIMEOUT: '25',
        PGRST_LOG_LEVEL: 'warn',
      },
    });
    // Start serving only after migrations have created the roles PostgREST logs in with.
    postgrestFn.node.addDependency(migrate);

    const httpApi = new apigw.HttpApi(this, 'HttpApi', {
      apiName: 'mat-log-api',
      description: 'Mat Log data API (PostgREST)',
    });
    httpApi.addRoutes({
      path: '/rest/v1/{proxy+}',
      methods: [apigw.HttpMethod.ANY],
      // A new ID (not 'Postgrest', the old Fargate VPC-link integration) so AWS creates a
      // fresh Lambda integration instead of trying to convert the old one in place.
      integration: new integrations.HttpLambdaIntegration('PostgrestLambda', postgrestFn),
    });
    // Food search: a Lambda holding the USDA key, outside the VPC so it can reach
    // USDA. Only signed-in users can call it; API Gateway checks their Cognito token.
    const foodSearchFn = new nodejs.NodejsFunction(this, 'FoodSearchFunction', {
      entry: join(lambdaDir, 'food-search', 'index.ts'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: props.usdaApiKey ? { USDA_API_KEY: props.usdaApiKey } : {},
      logGroup: logGroup('FoodSearchLogs'),
    });
    const foodSearch = new integrations.HttpLambdaIntegration('FoodSearch', foodSearchFn);
    httpApi.addRoutes({
      path: '/food/search',
      methods: [apigw.HttpMethod.GET],
      integration: foodSearch,
      authorizer: new authorizers.HttpJwtAuthorizer(
        'CognitoAuthorizer',
        `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`,
        { jwtAudience: [appClient.userPoolClientId] },
      ),
    });
    // The browser's CORS preflight carries no token, so it can't be authorized.
    httpApi.addRoutes({
      path: '/food/search',
      methods: [apigw.HttpMethod.OPTIONS],
      integration: foodSearch,
    });

    // Cap request rates so a bug or abuse can't run up the bill.
    const stage = httpApi.defaultStage!.node.defaultChild as apigw.CfnStage;
    stage.defaultRouteSettings = { throttlingRateLimit: 50, throttlingBurstLimit: 100 };

    // -------------------------------------------------------------------
    // Web app: a private bucket served only through CloudFront
    // -------------------------------------------------------------------
    let site: cloudfront.Distribution | undefined;
    if (props.webDir) {
      const siteBucket = new s3.Bucket(this, 'WebBucket', {
        blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
        encryption: s3.BucketEncryption.S3_MANAGED,
        enforceSSL: true,
        // Only holds build output, which every deploy uploads again.
        removalPolicy: RemovalPolicy.DESTROY,
        autoDeleteObjects: true,
      });
      // A custom domain needs a certificate (in us-east-1, where CloudFront reads them)
      // and DNS records pointing at the distribution.
      let certificate: acm.ICertificate | undefined;
      const siteDomains = props.domainName ? [props.domainName, `www.${props.domainName}`] : [];
      if (props.domainName && zone) {
        certificate = new acm.Certificate(this, 'WebCertificate', {
          domainName: props.domainName,
          subjectAlternativeNames: [`www.${props.domainName}`],
          // Proves you own the domain with a DNS record, added automatically.
          validation: acm.CertificateValidation.fromDns(zone),
        });
      }
      site = new cloudfront.Distribution(this, 'WebDistribution', {
        comment: 'Mat Log web app',
        defaultBehavior: {
          origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          compress: true,
        },
        defaultRootObject: 'index.html',
        // A single-page app: every path (like /fuel) loads index.html, and the router
        // picks the screen. S3 answers 403 for missing keys when listing isn't allowed.
        errorResponses: [403, 404].map((httpStatus) => ({
          httpStatus,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: Duration.seconds(0),
        })),
        // North America and Europe edge locations only: the cheapest tier.
        priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
        httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
        ...(certificate ? { domainNames: siteDomains, certificate } : {}),
      });
      if (zone) {
        const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(site));
        siteDomains.forEach((domain, i) => {
          const recordName = i === 0 ? undefined : domain;
          new route53.ARecord(this, `WebAlias${i}`, { zone: zone!, recordName, target });
          new route53.AaaaRecord(this, `WebAliasV6${i}`, { zone: zone!, recordName, target });
        });
      }

      // Upload the hashed bundles first with a long cache, then index.html with no
      // cache, so a visitor never gets an index.html that points at missing files.
      const assets = new s3deploy.BucketDeployment(this, 'WebAssets', {
        destinationBucket: siteBucket,
        sources: [s3deploy.Source.asset(props.webDir, { exclude: ['index.html'] })],
        cacheControl: [s3deploy.CacheControl.fromString('public, max-age=31536000, immutable')],
        // Keep older bundles so pages already open in a browser keep working.
        prune: false,
        memoryLimit: 512,
      });
      const index = new s3deploy.BucketDeployment(this, 'WebIndex', {
        destinationBucket: siteBucket,
        sources: [s3deploy.Source.asset(props.webDir, { exclude: ['*', '!index.html'] })],
        cacheControl: [s3deploy.CacheControl.fromString('no-cache')],
        prune: false,
        distribution: site,
        distributionPaths: ['/*'],
      });
      index.node.addDependency(assets);
    }

    // -------------------------------------------------------------------
    // Cost guardrail
    // -------------------------------------------------------------------
    // -------------------------------------------------------------------
    // Error alerts: email when the API or its Lambdas start failing. Three
    // alarms, inside CloudWatch's free 10. (The pre-sign-up trigger is left out
    // on purpose: refusing an under-13 sign-up counts as a Lambda error.)
    // -------------------------------------------------------------------
    const alarms = [
      new cloudwatch.Alarm(this, 'ApiServerErrorsAlarm', {
        alarmDescription: 'Mat Log API returned 5 or more server errors (5xx) in 5 minutes.',
        metric: httpApi.metricServerError({ period: Duration.minutes(5), statistic: 'Sum' }),
        threshold: 5,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      }),
      ...(
        [
          ['PostgrestErrorsAlarm', postgrestFn, 'the data API (PostgREST)'],
          ['FoodSearchErrorsAlarm', foodSearchFn, 'food search'],
        ] as const
      ).map(
        ([id, fn, what]) =>
          new cloudwatch.Alarm(this, id, {
            alarmDescription: `The Lambda for ${what} crashed or timed out in the last 5 minutes.`,
            metric: fn.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' }),
            threshold: 1,
            evaluationPeriods: 1,
            comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
            treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
          }),
      ),
    ];
    if (alertTopic) {
      for (const alarm of alarms) {
        alarm.addAlarmAction(new cwActions.SnsAction(alertTopic));
        alarm.addOkAction(new cwActions.SnsAction(alertTopic));
      }
    }

    if (props.alertEmail) {
      new budgets.CfnBudget(this, 'MonthlyBudget', {
        budget: {
          // No fixed name: changing the alerts replaces the budget, and AWS creates the
          // new one before deleting the old, so a fixed name would collide.
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount: props.monthlyBudgetUsd ?? 50, unit: 'USD' },
        },
        // Early warning at half, then 80% and 100% of actual spend, plus a heads-up
        // as soon as AWS forecasts the month will go over.
        notificationsWithSubscribers: (
          [
            ['ACTUAL', 50],
            ['ACTUAL', 80],
            ['ACTUAL', 100],
            ['FORECASTED', 100],
          ] as const
        ).map(([notificationType, threshold]) => ({
          notification: {
            notificationType,
            comparisonOperator: 'GREATER_THAN',
            threshold,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.alertEmail! }],
        })),
      });
    }

    // -------------------------------------------------------------------
    // Values for the app's .env
    // -------------------------------------------------------------------
    new CfnOutput(this, 'ApiUrl', {
      value: httpApi.apiEndpoint,
      description: 'EXPO_PUBLIC_API_URL',
    });
    new CfnOutput(this, 'Region', {
      value: this.region,
      description: 'EXPO_PUBLIC_COGNITO_REGION',
    });
    new CfnOutput(this, 'UserPoolClientId', {
      value: appClient.userPoolClientId,
      description: 'EXPO_PUBLIC_COGNITO_CLIENT_ID',
    });
    new CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new CfnOutput(this, 'DatabaseEndpoint', { value: dbHost });
    new CfnOutput(this, 'DatabaseKind', { value: databaseKind });
    if (site) {
      new CfnOutput(this, 'WebUrl', {
        value: `https://${props.domainName ?? site.distributionDomainName}`,
        description: 'Open the app in any browser',
      });
    }
  }
}
