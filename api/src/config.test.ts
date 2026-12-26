import { describe, expect, it } from 'vitest';
import { allowedOrigins, readConfig } from './config.ts';
import { testEnv } from './testSupport.ts';

describe('readConfig', () => {
	it('reads a full environment', () => {
		expect(readConfig(testEnv)).toEqual({
			ok: true,
			config: {
				fromAddress: 'bookings@example.com',
				fromName: 'Viva Vere',
				ownerAddress: 'owner@example.com',
				configurationSet: 'inquiry-test',
				rateTable: 'inquiry-rate-test',
				rateKeySalt: 'test-salt-0123456789abcdef',
				rateIpMax: 5,
				rateIpWindowSeconds: 3600,
				rateIpDailyMax: 10,
				rateGlobalDailyMax: 100,
				rateEmailDailyMax: 2,
				siteOrigin: 'https://example.com'
			}
		});
	});

	it('defaults the limits and the sender name', () => {
		const result = readConfig({
			...testEnv,
			INQUIRY_FROM_NAME: undefined,
			RATE_IP_MAX: undefined,
			RATE_IP_WINDOW_SECONDS: '',
			RATE_IP_DAILY_MAX: undefined,
			RATE_GLOBAL_DAILY_MAX: undefined,
			RATE_EMAIL_DAILY_MAX: ''
		});
		expect(result.ok && result.config).toMatchObject({
			fromName: 'Viva Vere',
			rateIpMax: 5,
			rateIpWindowSeconds: 3600,
			rateIpDailyMax: 10,
			rateGlobalDailyMax: 100,
			rateEmailDailyMax: 2
		});
	});

	it('reads the two daily limits when they are set', () => {
		const result = readConfig({ ...testEnv, RATE_IP_DAILY_MAX: '25', RATE_EMAIL_DAILY_MAX: '4' });
		expect(result.ok && result.config).toMatchObject({ rateIpDailyMax: 25, rateEmailDailyMax: 4 });
	});

	it('names every missing variable, and only names', () => {
		const result = readConfig({});
		expect(result).toEqual({
			ok: false,
			missing: ['INQUIRY_FROM_ADDRESS', 'INQUIRY_OWNER_ADDRESS', 'SES_CONFIGURATION_SET', 'RATE_TABLE', 'RATE_KEY_SALT', 'SITE_ORIGIN']
		});
	});

	it('refuses unusable values by name', () => {
		const bad = (overrides: Record<string, string>) => {
			const result = readConfig({ ...testEnv, ...overrides });
			return result.ok ? [] : result.missing;
		};
		expect(bad({ INQUIRY_FROM_ADDRESS: 'not-an-address' })).toEqual(['INQUIRY_FROM_ADDRESS']);
		expect(bad({ INQUIRY_OWNER_ADDRESS: 'a@example.com\r\nBcc: b@example.com' })).toEqual(['INQUIRY_OWNER_ADDRESS']);
		expect(bad({ RATE_KEY_SALT: 'short' })).toEqual(['RATE_KEY_SALT']);
		expect(bad({ SITE_ORIGIN: 'example.com' })).toEqual(['SITE_ORIGIN']);
		expect(bad({ SITE_ORIGIN: 'https://example.com/path' })).toEqual(['SITE_ORIGIN']);
		expect(bad({ RATE_IP_MAX: '0' })).toEqual(['RATE_IP_MAX']);
		expect(bad({ RATE_IP_WINDOW_SECONDS: '1.5' })).toEqual(['RATE_IP_WINDOW_SECONDS']);
		expect(bad({ RATE_GLOBAL_DAILY_MAX: 'many' })).toEqual(['RATE_GLOBAL_DAILY_MAX']);
		expect(bad({ RATE_IP_DAILY_MAX: '-1' })).toEqual(['RATE_IP_DAILY_MAX']);
		expect(bad({ RATE_EMAIL_DAILY_MAX: '0' })).toEqual(['RATE_EMAIL_DAILY_MAX']);
		expect(bad({ RATE_EMAIL_DAILY_MAX: '2.5' })).toEqual(['RATE_EMAIL_DAILY_MAX']);
	});

	it('normalises the origin', () => {
		const result = readConfig({ ...testEnv, SITE_ORIGIN: 'https://Example.com/' });
		expect(result.ok && result.config.siteOrigin).toBe('https://example.com');
	});
});

describe('allowedOrigins', () => {
	it('allows the origin and its www twin, either way round', () => {
		expect(allowedOrigins('https://example.com')).toEqual(['https://example.com', 'https://www.example.com']);
		expect(allowedOrigins('https://www.example.com')).toEqual(['https://www.example.com', 'https://example.com']);
		expect(allowedOrigins('http://localhost:7780')).toEqual(['http://localhost:7780', 'http://www.localhost:7780']);
	});
});
