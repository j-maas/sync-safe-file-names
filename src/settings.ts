import * as z from "zod";
import {
	LiteralReplacementSerialized,
	ReplacementSerialized,
} from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

export const SystemReplacementSetting = z.object({
	id: z.string(),
	name: z.string(),
	replacement: LiteralReplacementSerialized,
	active: z.boolean(),
});
export type SystemReplacementSetting = z.infer<typeof SystemReplacementSetting>;

export const SyncSafeSettings = z.compile(
	z.object({
		version: z.literal(2),
		renameAutomatically: z.boolean(),
		addOriginalAlias: z.boolean(),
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
			characters: NonEmptyString.fromStringOrThrow('<>:"/\\|?*'),
			replacement: "-",
		},
		active: true,
	},
	{
		id: quotesReplacementId,
		name: "Quotes",
		replacement: {
			characters: NonEmptyString.fromStringOrThrow("“”‘’«»„‚"),
			replacement: "'",
		},
		active: true,
	},
	{
		id: dashesReplacementId,
		name: "Dashes",
		replacement: {
			characters: NonEmptyString.fromStringOrThrow("—–"),
			replacement: "-",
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

	const currentSettingsResult = SyncSafeSettings.safeParse(loadedSettings);
	if (currentSettingsResult.success) {
		return currentSettingsResult.data;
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
