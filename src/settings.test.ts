import { describe, expect, test } from "@jest/globals";
import {
	buildReplacements,
	dashesReplacementId,
	defaultSettings,
	legacyDefaultAdditionalCharacters,
	migratedAllowlistReplacementName,
	migrateLoadedSettings,
	recommendedReplacementSettings,
	SyncSafeSettings,
} from "./settings";
import { normalize } from "./safe-name";

type LegacySettings = {
	renameAutomatically: boolean;
	addOriginalAlias: boolean;
	additionalCharacters: string;
	forceLowercase: boolean;
	trimWhitespace: boolean;
};

// Copy of `getSafeName` from version 1.1.2, used as the reference for the old behavior.
function legacyGetSafeName(raw: string, settings: LegacySettings): string {
	const safeAdditionalCharacters = settings.additionalCharacters.replace(
		/[[\]]/g,
		"",
	);
	const regexp = new RegExp(
		`[^-a-zA-Z0-9._ ${safeAdditionalCharacters}]`,
		"g",
	);
	let result = raw;
	if (settings.forceLowercase) {
		result = result.toLocaleLowerCase();
	}
	result = result.replace(/[\u2013\u2014]/g, "-").replace(regexp, "-");
	if (settings.trimWhitespace) {
		result = result.trim();
	}
	return result;
}

function legacySettings(
	overrides: Partial<LegacySettings> = {},
): LegacySettings {
	return {
		renameAutomatically: true,
		addOriginalAlias: true,
		additionalCharacters: legacyDefaultAdditionalCharacters,
		forceLowercase: false,
		trimWhitespace: true,
		...overrides,
	};
}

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
			const loadedSettings: SyncSafeSettings = {
				version: 2,
				systemReplacements: recommendedReplacementSettings,
				customReplacements: [],
				renameAutomatically: false,
				addOriginalAlias: false,
				forceLowercase: true,
				trimWhitespace: false,
			};
			const migrated = migrateLoadedSettings(
				SyncSafeSettings.encode(loadedSettings),
			);
			expect(migrated).toStrictEqual(loadedSettings);
		});

		test("migrates v1 settings with default additional characters to the new defaults", () => {
			const migrated = migrateLoadedSettings(
				legacySettings({
					renameAutomatically: false,
					forceLowercase: true,
				}),
			);
			expect(migrated).toStrictEqual({
				...defaultSettings,
				renameAutomatically: false,
				forceLowercase: true,
			});
		});

		test("migrates changed additional characters to an allowlist regex", () => {
			const migrated = migrateLoadedSettings(
				legacySettings({
					addOriginalAlias: false,
					additionalCharacters: "&+'(),$€",
					trimWhitespace: false,
				}),
			);
			expect(migrated).toStrictEqual({
				version: 2,
				renameAutomatically: true,
				addOriginalAlias: false,
				forceLowercase: false,
				trimWhitespace: false,
				systemReplacements: recommendedReplacementSettings.map((s) => ({
					...s,
					active: s.id === dashesReplacementId,
				})),
				customReplacements: [
					{
						name: migratedAllowlistReplacementName,
						active: true,
						replacement: {
							kind: "regex",
							replacement: {
								regex: "[^-a-zA-Z0-9._ &+'(),$€]",
								replacement: "-",
							},
						},
					},
				],
			});
		});

		test("treats empty additional characters as a change from the default", () => {
			const migrated = migrateLoadedSettings(
				legacySettings({ additionalCharacters: "" }),
			);
			expect(migrated.systemReplacements).toStrictEqual(
				recommendedReplacementSettings.map((s) => ({
					...s,
					active: s.id === dashesReplacementId,
				})),
			);
			expect(migrated.customReplacements).toStrictEqual([
				{
					name: migratedAllowlistReplacementName,
					active: true,
					replacement: {
						kind: "regex",
						replacement: {
							regex: "[^-a-zA-Z0-9._ ]",
							replacement: "-",
						},
					},
				},
			]);
		});

		test("falls back to defaults and keeps old settings if the old characters cannot form a regex", () => {
			// A trailing backslash escapes the closing bracket. Version 1 threw on every rename with this.
			const old = legacySettings({ additionalCharacters: "a\\" });
			const migrated = migrateLoadedSettings(old);
			expect(migrated).toStrictEqual({
				...defaultSettings,
				previousSettings: old,
			});
		});

		describe("behaves like version 1 after migrating", () => {
			const additionalCharacterSets = [
				"&+'(),$€",
				"",
				"äöü",
				"[]",
				"^",
				"a-f",
				"?:",
				'"<>',
				"\\\\",
				"-",
				// Version 1 converted dashes even when they were allowed.
				"–—",
				"\n",
			];
			const names = [
				"Plain name",
				"Ärger mit Übergrößen",
				"What? Why: because <this> \"works\" | / \\",
				"“smart” ‘quotes’ «guillemets»",
				"dash–en dash—em",
				"emoji 🎉 and 日本語",
				"brackets [x] and (y)",
				"  padded  ",
				"a^b-c.d_e",
				"tab\there",
				"",
			];

			test.each(additionalCharacterSets)(
				"for additional characters %j",
				(additionalCharacters) => {
					for (const forceLowercase of [false, true]) {
						for (const trimWhitespace of [false, true]) {
							const old = legacySettings({
								additionalCharacters,
								forceLowercase,
								trimWhitespace,
							});
							const migrated = migrateLoadedSettings(old);
							const replacements = buildReplacements(migrated);
							for (const name of names) {
								expect(
									normalize(name, replacements, migrated),
								).toBe(legacyGetSafeName(name, old));
							}
						}
					}
				},
			);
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
