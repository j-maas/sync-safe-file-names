import { describe, expect, test } from "@jest/globals";
import {
	defaultSettings,
	migrateLoadedSettings,
	recommendedReplacementSettings,
} from "./settings";

describe("SyncSafeSettings", () => {
	describe("migrateLoadedSettings", () => {
		test("returns default settings when loaded settings are undefined", () => {
			const loadedSettings = undefined;
			const migrated = migrateLoadedSettings(loadedSettings);
			expect(migrated).toStrictEqual(defaultSettings);
		});

		test("returns default settings when loaded settings are null", () => {
			const loadedSettings = null;
			const migrated = migrateLoadedSettings(loadedSettings);
			expect(migrated).toStrictEqual(defaultSettings);
		});

		test("passes valid settings through", () => {
			const loadedSettings = {
				version: 2,
				systemReplacements: recommendedReplacementSettings,
				replacements: [],
				renameAutomatically: false,
				addOriginalAlias: false,
				additionalCharacters: "&+'(),$€",
				forceLowercase: true,
				trimWhitespace: false,
			};
			const migrated = migrateLoadedSettings(loadedSettings);
			expect(migrated).toStrictEqual(loadedSettings);
		});

		test("migrates v1 settings to new settings", () => {
			const loadedSettings = {
				renameAutomatically: false,
				addOriginalAlias: false,
				additionalCharacters: "&+'(),$€",
				forceLowercase: true,
				trimWhitespace: false,
			};
			const migrated = migrateLoadedSettings(loadedSettings);
			expect(migrated).toStrictEqual({
				version: 2,
				systemReplacements: recommendedReplacementSettings,
				replacements: [],
				renameAutomatically: false,
				addOriginalAlias: false,
				additionalCharacters: "&+'(),$€",
				forceLowercase: true,
				trimWhitespace: false,
			});
		});

		test("on invalid settings, returns defaults and keeps the invalid settings", () => {
			const loadedSettings = {
				something: "invalid",
			};
			const migrated = migrateLoadedSettings(loadedSettings);
			expect(migrated).toStrictEqual({
				...defaultSettings,
				previousSettings: loadedSettings,
			});
		});
	});
});
