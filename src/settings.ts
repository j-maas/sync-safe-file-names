import * as z from "zod";
import { LiteralReplacementSerialized } from "./replacement";

export const SystemReplacementSetting = z.object({
	id: z.string(),
	name: z.string(),
	characters: z.string(),
	replacement: z.string(),
	active: z.boolean(),
});
export type SystemReplacementSetting = z.infer<typeof SystemReplacementSetting>;

const SyncSafeSettings = z.compile(
	z.object({
		version: z.literal(2),
		renameAutomatically: z.boolean(),
		addOriginalAlias: z.boolean(),
		systemReplacements: z.array(SystemReplacementSetting),
		customReplacements: z.array(
			z.object({
				replacement: LiteralReplacementSerialized,
				active: z.boolean(),
			}),
		),
		forceLowercase: z.boolean(),
		trimWhitespace: z.boolean(),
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
		characters: '<>:"/\\|?*',
		replacement: "-",
		active: true,
	},
	{
		id: quotesReplacementId,
		name: "Quotes",
		characters: "“”‘’«»„‚",
		replacement: "'",
		active: true,
	},
	{
		id: dashesReplacementId,
		name: "Dashes",
		characters: "—–",
		replacement: "-",
		active: true,
	},
];

export const defaultSettings: SyncSafeSettings = {
	version: 2,
	renameAutomatically: true,
	systemReplacements: recommendedReplacementSettings,
	customReplacements: [],
	addOriginalAlias: true,
	forceLowercase: false,
	trimWhitespace: true,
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

	if (SyncSafeSettings.validate(loadedSettings)) {
		return loadedSettings;
	} else if (SyncSafeSettingsV1.validate(loadedSettings)) {
		return migrateSettings(loadedSettings);
	}

	// Could not parse the settings under a known schema.
	return {
		...defaultSettings,
		previousSettings: loadedSettings,
	};
}

function migrateSettings(settings: SyncSafeSettingsV1): SyncSafeSettings {
	return {
		...settings,
		version: 2,
		systemReplacements: recommendedReplacementSettings,
		customReplacements: [],
	};
}

const SyncSafeSettingsV1 = z.compile(
	z.object({
		renameAutomatically: z.boolean(),
		addOriginalAlias: z.boolean(),
		additionalCharacters: z.string(),
		forceLowercase: z.boolean(),
		trimWhitespace: z.boolean(),
	}),
);

type SyncSafeSettingsV1 = z.infer<typeof SyncSafeSettingsV1>;
