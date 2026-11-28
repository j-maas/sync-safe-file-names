import { describe, expect, test } from "@jest/globals";
import * as z from "zod/mini";
import {
	buildReplacements,
	dashesReplacementId,
	defaultSettings,
	legacyDefaultAdditionalCharacters,
	migratedAllowlistReplacementName,
	migrateLoadedSettings,
	SyncSafeSettings,
} from "./settings";
import { normalize } from "./safe-name";
import { success } from "./utils/result";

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

function expectSameAsLegacy(
	name: string,
	replacements: ReturnType<typeof buildReplacements>,
	migrated: Parameters<typeof normalize>[2],
	old: Parameters<typeof legacyGetSafeName>[1],
) {
	expect(normalize(name, replacements, migrated)).toStrictEqual(
		success(legacyGetSafeName(name, old)),
	);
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

		test("returns a copy of the default settings that can be changed safely", () => {
			const migrated = migrateLoadedSettings(undefined);
			migrated.systemReplacements[0].active = false;
			migrated.customReplacements.push({
				name: "x",
				active: true,
				replacement: {
					kind: "regex",
					replacement: { regex: "x", replacement: "y" },
				},
			});

			expect(defaultSettings.systemReplacements[0].active).toBe(true);
			expect(defaultSettings.customReplacements).toHaveLength(0);
		});

		describe("recommended replacements", () => {
			const stored = (systemReplacements: unknown) => ({
				...z.encode(SyncSafeSettings, defaultSettings),
				systemReplacements,
			});

			test("adds replacements without a stored switch as active", () => {
				const migrated = migrateLoadedSettings(
					stored([{ id: "os", active: false }]),
				);
				expect(migrated.systemReplacements).toStrictEqual([
					{ id: "os", active: false },
					{ id: "quotes", active: true },
					{ id: "dashes", active: true },
				]);
			});

			test("drops unknown ids and restores the order", () => {
				const migrated = migrateLoadedSettings(
					stored([
						{ id: "dashes", active: false },
						{ id: "unknown", active: true },
						{ id: "os", active: true },
					]),
				);
				expect(migrated.systemReplacements).toStrictEqual([
					{ id: "os", active: true },
					{ id: "quotes", active: true },
					{ id: "dashes", active: false },
				]);
			});

			test("ignores replacement definitions stored in the settings", () => {
				const migrated = migrateLoadedSettings(
					stored([
						{
							id: "os",
							name: "Changed",
							active: true,
							replacement: {
								kind: "literal",
								replacement: {
									characters: "x",
									replacement: "y",
								},
							},
						},
					]),
				);
				expect(migrated.systemReplacements[0]).toStrictEqual({
					id: "os",
					active: true,
				});
				expect(
					normalize("a:b", buildReplacements(migrated), {
						forceLowercase: false,
						trimWhitespace: true,
						maxNameLength: 255,
					}),
				).toStrictEqual(success("a-b"));
			});

			test("replaces a backslash by default", () => {
				expect(
					normalize("a\\b", buildReplacements(defaultSettings), {
						forceLowercase: false,
						trimWhitespace: true,
						maxNameLength: 255,
					}),
				).toStrictEqual(success("a-b"));
			});
		});

		test("passes valid settings through", () => {
			const loadedSettings: SyncSafeSettings = {
				version: 2,
				systemReplacements: defaultSettings.systemReplacements,
				customReplacements: [],
				renameAutomatically: false,
				addOriginalAlias: false,
				originalNameProperty: "title",
				originalNameFormat: "text",
				forceLowercase: true,
				trimWhitespace: false,
				maxNameLength: 100,
			};
			const migrated = migrateLoadedSettings(
				z.encode(SyncSafeSettings, loadedSettings),
			);
			expect(migrated).toStrictEqual(loadedSettings);
		});

		test("uses the default maximum name length when it was not saved", () => {
			const { maxNameLength, ...savedWithoutLength } =
				z.encode(SyncSafeSettings, defaultSettings);
			const migrated = migrateLoadedSettings(savedWithoutLength);
			expect(migrated.maxNameLength).toBe(defaultSettings.maxNameLength);
			expect(migrated.previousSettings).toBeUndefined();
		});

		test("uses the default original name property and format when they were not saved", () => {
			const {
				originalNameProperty,
				originalNameFormat,
				...savedWithoutProperty
			} = z.encode(SyncSafeSettings, defaultSettings);
			const migrated = migrateLoadedSettings(savedWithoutProperty);
			expect(migrated.originalNameProperty).toBe("aliases");
			expect(migrated.originalNameFormat).toBe("list");
			expect(migrated.previousSettings).toBeUndefined();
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
				originalNameProperty: "aliases",
				originalNameFormat: "list",
				forceLowercase: false,
				trimWhitespace: false,
				maxNameLength: 255,
				systemReplacements: defaultSettings.systemReplacements.map(
					(s) => ({
						...s,
						active: s.id === dashesReplacementId,
					}),
				),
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
				defaultSettings.systemReplacements.map((s) => ({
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

		describe("with fields that older releases did not store", () => {
			// What version 1.1.2 stores. There is no `trimWhitespace` yet, because it always trimmed.
			const stored112 = {
				renameAutomatically: false,
				addOriginalAlias: false,
				additionalCharacters: "&+",
				forceLowercase: true,
			};
			// What version 1.0.x stores. There is no `forceLowercase` yet.
			const stored10x = {
				renameAutomatically: true,
				addOriginalAlias: true,
				additionalCharacters: "&+",
			};

			test("migrates version 1.1.2 settings and keeps trimming on", () => {
				const migrated = migrateLoadedSettings(stored112);
				expect(migrated).toMatchObject({
					version: 2,
					renameAutomatically: false,
					addOriginalAlias: false,
					forceLowercase: true,
					trimWhitespace: true,
				});
				expect(migrated.customReplacements).toHaveLength(1);
				expect(migrated).not.toHaveProperty("previousSettings");
			});

			test("migrates version 1.0.x settings and keeps lowercasing off", () => {
				const migrated = migrateLoadedSettings(stored10x);
				expect(migrated).toMatchObject({
					version: 2,
					forceLowercase: false,
					trimWhitespace: true,
				});
				expect(migrated.customReplacements).toHaveLength(1);
			});

			test("gives the new defaults for version 1.1.2 settings with the default characters", () => {
				const migrated = migrateLoadedSettings({
					...stored112,
					additionalCharacters: legacyDefaultAdditionalCharacters,
				});
				expect(migrated).toStrictEqual({
					...defaultSettings,
					renameAutomatically: false,
					addOriginalAlias: false,
					forceLowercase: true,
				});
			});

			test("treats missing additional characters as the default", () => {
				const migrated = migrateLoadedSettings({
					renameAutomatically: true,
				});
				expect(migrated).toStrictEqual(defaultSettings);
			});

			test("still behaves like version 1.1.2, which always trimmed", () => {
				const migrated = migrateLoadedSettings(stored112);
				const replacements = buildReplacements(migrated);
				const old = legacySettings({
					...stored112,
					trimWhitespace: true,
				});
				for (const name of ["  Ärger & Co  ", "tab\there", "Ok"]) {
					expectSameAsLegacy(name, replacements, migrated, old);
				}
			});

			test("does not mistake unknown or mistyped data for version 1", () => {
				for (const loaded of [
					{ ...stored112, somethingElse: true },
					{ ...stored112, forceLowercase: "yes" },
					["a"],
					"text",
				]) {
					expect(migrateLoadedSettings(loaded)).toStrictEqual({
						...defaultSettings,
						previousSettings: loaded,
					});
				}
			});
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
				'What? Why: because <this> "works" |',
				"“smart” ‘quotes’ «guillemets»",
				"dash–en dash—em",
				"emoji 🎉 and 日本語",
				"brackets [x] and (y)",
				"  padded  ",
				"a^b-c.d_e",
				"tab\there",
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
								expectSameAsLegacy(
									name,
									replacements,
									migrated,
									old,
								);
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
