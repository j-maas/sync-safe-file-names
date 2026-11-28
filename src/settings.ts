import * as z from "zod/mini";
import {
	LiteralReplacement,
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
	active: z.boolean(),
});
export type SystemReplacementSetting = z.infer<typeof SystemReplacementSetting>;

export const SyncSafeSettings = z.object({
	version: z.literal(2),
	renameAutomatically: z.boolean(),
	addOriginalAlias: z.boolean(),
	// Settings saved before this existed do not have it.
	originalNameProperty: z._default(z.string(), "aliases"),
	originalNameFormat: z._default(z.enum(["list", "text"]), "list"),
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
	maxNameLength: z._default(
		z.int().check(z.minimum(1)),
		defaultMaxNameLength,
	),
	previousSettings: z.optional(z.unknown()),
});
export type SyncSafeSettings = z.infer<typeof SyncSafeSettings>;

export const osReplacementId = "os";
export const quotesReplacementId = "quotes";
export const dashesReplacementId = "dashes";
export type RecommendedReplacement = {
	id: string;
	name: string;
	characters: NonEmptyString;
	replacement: string;
};

/**
 * The recommended replacements, in the order they run.
 */
export const recommendedReplacements: RecommendedReplacement[] = [
	{
		id: osReplacementId,
		name: "Operating system compatibility",
		characters: NonEmptyString.fromStringOrThrow('<>:"/\\|?*'),
		replacement: "-",
	},
	{
		id: quotesReplacementId,
		name: "Quotes",
		characters: NonEmptyString.fromStringOrThrow("“”‘’«»„‚"),
		replacement: "'",
	},
	{
		id: dashesReplacementId,
		name: "Dashes",
		characters: NonEmptyString.fromStringOrThrow("—–"),
		replacement: "-",
	},
];

function systemReplacementSettings(
	isActive: (id: string) => boolean,
): SystemReplacementSetting[] {
	return recommendedReplacements.map(({ id }) => ({
		id,
		active: isActive(id),
	}));
}

/**
 * Makes the stored switches match the hard-coded recommended replacements: unknown ids are dropped, and replacements without a stored switch (e.g. newly added ones) are active.
 */
function reconcileSystemReplacements(
	stored: SystemReplacementSetting[],
): SystemReplacementSetting[] {
	return systemReplacementSettings(
		(id) => stored.find((setting) => setting.id === id)?.active ?? true,
	);
}

export const defaultSettings: SyncSafeSettings = {
	version: 2,
	renameAutomatically: true,
	systemReplacements: systemReplacementSettings(() => true),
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
		return structuredClone(defaultSettings);
	}

	const currentSettingsResult = z.safeParse(SyncSafeSettings, loadedSettings);
	if (currentSettingsResult.success) {
		return {
			...currentSettingsResult.data,
			systemReplacements: reconcileSystemReplacements(
				currentSettingsResult.data.systemReplacements,
			),
		};
	}

	const v1SettingsResult = z.safeParse(SyncSafeSettingsV1, loadedSettings);
	if (v1SettingsResult.success) {
		return migrateSettings(v1SettingsResult.data);
	}

	// Could not parse the settings under a known schema.
	return {
		...structuredClone(defaultSettings),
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
	"Allowed characters (migrated from version 1)";

function migrateSettings(settings: SyncSafeSettingsV1): SyncSafeSettings {
	const { additionalCharacters, ...unchangedSettings } = settings;
	const migrated: SyncSafeSettings = {
		...unchangedSettings,
		version: 2,
		systemReplacements: systemReplacementSettings(() => true),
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
	migrated.systemReplacements = systemReplacementSettings(
		(id) => id === dashesReplacementId,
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
	const activeSystemIds = new Set(
		settings.systemReplacements
			.filter((setting) => setting.active)
			.map((setting) => setting.id),
	);
	const system = recommendedReplacements
		.filter((recommended) => activeSystemIds.has(recommended.id))
		.map((recommended) =>
			LiteralReplacement.from(
				recommended.characters,
				recommended.replacement,
			),
		);
	const custom = settings.customReplacements
		.filter((setting) => setting.active)
		.map((setting) => toReplacement(setting.replacement));
	return [...system, ...custom];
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
	renameAutomatically: z._default(z.boolean(), true),
	addOriginalAlias: z._default(z.boolean(), true),
	additionalCharacters: z._default(
		z.string(),
		legacyDefaultAdditionalCharacters,
	),
	forceLowercase: z._default(z.boolean(), false),
	trimWhitespace: z._default(z.boolean(), true),
});

type SyncSafeSettingsV1 = z.infer<typeof SyncSafeSettingsV1>;
