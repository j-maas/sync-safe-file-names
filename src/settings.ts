import * as z from "zod";
import {
	LiteralReplacement,
	LiteralReplacementKindSerialized,
	RegexReplacement,
	Replacement,
	ReplacementSerialized,
} from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

/**
 * Default for the longest allowed name. Most file systems limit names to 255
 * bytes. Longer names are truncated.
 */
export const defaultMaxNameLength = 255;

export const SystemReplacementSetting = z.object({
	id: z.string(),
	name: z.string(),
	replacement: LiteralReplacementKindSerialized,
	active: z.boolean(),
});
export type SystemReplacementSetting = z.infer<typeof SystemReplacementSetting>;

export const SyncSafeSettings = z.compile(
	z.object({
		version: z.literal(2),
		renameAutomatically: z.boolean(),
		addOriginalAlias: z.boolean(),
		// Settings saved before this existed do not have it.
		originalNameProperty: z.string().default("aliases"),
		originalNameFormat: z.enum(["list", "text"]).default("list"),
		systemReplacements: z.array(SystemReplacementSetting),
		customReplacements: z.array(
			z.object({
				replacement: ReplacementSerialized,
				name: z.string(),
				active: z.boolean(),
			}),
		),
		forceLowercase: z.boolean(),
		trimWhitespace: z.boolean(),
		// Settings saved before this existed do not have it.
		maxNameLength: z.number().int().min(1).default(defaultMaxNameLength),
		previousSettings: z.unknown().optional(),
	}),
);
export type SyncSafeSettings = z.infer<typeof SyncSafeSettings>;

export const osReplacementId = "os";
export const quotesReplacementId = "quotes";
export const dashesReplacementId = "dashes";
export const recommendedReplacementSettings: SystemReplacementSetting[] = [
	{
		id: osReplacementId,
		name: "Operating system compatibility",
		replacement: {
			kind: "literal",
			replacement: {
				characters: NonEmptyString.fromStringOrThrow('<>:"/\\|?*'),
				replacement: "-",
			},
		},
		active: true,
	},
	{
		id: quotesReplacementId,
		name: "Quotes",
		replacement: {
			kind: "literal",
			replacement: {
				characters: NonEmptyString.fromStringOrThrow("“”‘’«»„‚"),
				replacement: "'",
			},
		},
		active: true,
	},
	{
		id: dashesReplacementId,
		name: "Dashes",
		replacement: {
			kind: "literal",
			replacement: {
				characters: NonEmptyString.fromStringOrThrow("—–"),
				replacement: "-",
			},
		},
		active: true,
	},
];

export const defaultSettings: SyncSafeSettings = {
	version: 2,
	renameAutomatically: true,
	systemReplacements: recommendedReplacementSettings,
	customReplacements: [],
	addOriginalAlias: true,
	originalNameProperty: "aliases",
	originalNameFormat: "list",
	forceLowercase: false,
	trimWhitespace: true,
	maxNameLength: defaultMaxNameLength,
};

export function mergeIntoDefaultSettings(
	settings: Partial<SyncSafeSettings>,
): SyncSafeSettings {
	return Object.assign({}, defaultSettings, settings);
}

export function migrateLoadedSettings(
	loadedSettings: unknown,
): SyncSafeSettings {
	if (loadedSettings === undefined || loadedSettings === null) {
		return defaultSettings;
	}

	const currentSettingsResult = SyncSafeSettings.safeParse(loadedSettings);
	if (currentSettingsResult.success) {
		return currentSettingsResult.data;
	}

	const v1SettingsResult = SyncSafeSettingsV1.safeParse(loadedSettings);
	if (v1SettingsResult.success) {
		return migrateSettings(v1SettingsResult.data);
	}

	// Could not parse the settings under a known schema.
	return {
		...defaultSettings,
		previousSettings: loadedSettings,
	};
}

/**
 * The default of the `additionalCharacters` setting in version 1. Users who never changed it get the new default behavior instead of a migrated rule.
 */
export const legacyDefaultAdditionalCharacters =
	"&+'(),$€ÄäÖöÜüßÀàÉéÈèÇçÂâÊêËëÏïÎîÔôŒœÆæ";

// Characters that version 1 always allowed.
const legacyBaseCharacters = "-a-zA-Z0-9._ ";

export const migratedAllowlistReplacementName =
	"Settings from version 1: Replace all except allowed characters";

function migrateSettings(settings: SyncSafeSettingsV1): SyncSafeSettings {
	const { additionalCharacters, ...unchangedSettings } = settings;
	const migrated: SyncSafeSettings = {
		...unchangedSettings,
		version: 2,
		systemReplacements: recommendedReplacementSettings,
		customReplacements: [],
		originalNameProperty: defaultSettings.originalNameProperty,
		originalNameFormat: defaultSettings.originalNameFormat,
		maxNameLength: defaultMaxNameLength,
	};

	if (additionalCharacters === legacyDefaultAdditionalCharacters) {
		return migrated;
	}

	// Version 1 allowed only a fixed set of characters plus the additional ones and replaced everything else with a hyphen. To preserve that, we add a regex replacement that does exactly this.
	// The regex is constructed like in version 1, including how it handles brackets.
	const allowedCharacters = additionalCharacters.replace(/[[\]]/g, "");
	const regex = `[^${legacyBaseCharacters}${allowedCharacters}]`;
	if (!RegexReplacement.from(regex, "-").success) {
		// Version 1 could not work with these settings either. Fall back to the new defaults, but keep the old settings around.
		return { ...migrated, previousSettings: settings };
	}

	// Version 1 only converted dashes. The other recommended rules would change which characters survive, so they stay off.
	migrated.systemReplacements = recommendedReplacementSettings.map(
		(setting) =>
			setting.id === dashesReplacementId
				? setting
				: { ...setting, active: false },
	);
	migrated.customReplacements.push({
		name: migratedAllowlistReplacementName,
		active: true,
		replacement: {
			kind: "regex",
			replacement: { regex, replacement: "-" },
		},
	});
	return migrated;
}

/**
 * Creates the replacements that are active in the settings, system replacements first.
 * @throws If a stored regex is invalid.
 */
export function buildReplacements(settings: SyncSafeSettings): Replacement[] {
	return [...settings.systemReplacements, ...settings.customReplacements]
		.filter((setting) => setting.active)
		.map((setting) => toReplacement(setting.replacement));
}

function toReplacement(serialized: ReplacementSerialized): Replacement {
	if (serialized.kind === "literal") {
		return LiteralReplacement.deserialize(serialized.replacement);
	}

	const result = RegexReplacement.deserialize(serialized.replacement);
	if (!result.success) {
		throw new Error(
			`Serialized regex '${serialized.replacement.regex}' is invalid.`,
		);
	}
	return result.data;
}

// Older releases did not store all of these fields: Version 1.0.x has no `forceLowercase`, and no release stores `trimWhitespace` (versions up to 1.1.2 always trimmed). Missing fields therefore fall back to what those versions did. Unknown fields are rejected, so other shapes are not mistaken for version 1.
const SyncSafeSettingsV1 = z.strictObject({
	renameAutomatically: z.boolean().default(true),
	addOriginalAlias: z.boolean().default(true),
	additionalCharacters: z.string().default(legacyDefaultAdditionalCharacters),
	forceLowercase: z.boolean().default(false),
	trimWhitespace: z.boolean().default(true),
});

type SyncSafeSettingsV1 = z.infer<typeof SyncSafeSettingsV1>;
