// The Lambda entry point (`index.handler` in the built bundle): the inquiry
// API wired to SES and DynamoDB. Runs behind a function URL (payload format
// 2.0) that only CloudFront can reach.

import { createInquiryHandler } from './app.ts';
import { sesClient, sesMailer } from './mailer.ses.ts';
import { dynamoClient, dynamoRateStore } from './rateStore.dynamo.ts';

// One client each per instance, so a warm instance reuses its connections.
// Region and credentials come from the function's own environment and role.
const ses = sesClient();
const dynamo = dynamoClient();

export const handler = createInquiryHandler({
	env: () => process.env,
	mailer: (config) =>
		sesMailer({
			client: ses,
			fromName: config.fromName,
			fromAddress: config.fromAddress,
			configurationSet: config.configurationSet
		}),
	rateStore: (config) => dynamoRateStore({ client: dynamo, table: config.rateTable })
});
