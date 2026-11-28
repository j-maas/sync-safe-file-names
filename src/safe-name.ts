import { Replacement } from "./replacement";
import { failure, Result, success } from "./utils/result";

export const baseCharacters = "-a-zA-Z0-9._ ";

export type SafeNameSettings = {
	forceLowercase: boolean;
	trimWhitespace: boolean;
	/** Longest allowed name, including the file extension. Longer names are truncated. */
	maxNameLength: number;
};

/**
 * Default for the longest allowed name. Most file systems limit names to 255
 * bytes. Longer names are truncated. The limit also bounds how far a name may
 * grow while it is being normalized, which aborts early for replacement rules
 * that grow their input (e.g. `a` → `aa`, repeated) instead of exhausting
 * memory.
 */
export const defaultMaxNameLength = 255;

export type NormalizeError =
	| { code: "too-long"; data: { maxLength: number } }
	| { code: "empty"; data: { attempted: string } }
	| { code: "only-dots"; data: { attempted: string } }
	| { code: "path-separator"; data: { attempted: string } };

export function describeNormalizeError(error: NormalizeError): string {
	switch (error.code) {
		case "too-long":
			return `is longer than ${error.data.maxLength} characters`;
		case "empty":
			return "is empty";
		case "only-dots":
			return "consists only of dots";
		case "path-separator":
			// A backslash is followed by a space so Markdown does not treat it as an escape.
			return "contains a path separator such as / (slash) or \\ (backslash)";
	}
}

export function getSafeFilename(
	file: { basename: string; extension: string },
	replacements: Replacement[],
	settings: SafeNameSettings,
): Result<string, NormalizeError> {
	if (file.extension === "") {
		return normalize(file.basename, replacements, settings);
	}

	const suffix = "." + file.extension;
	const result = normalizeWithin(
		file.basename,
		replacements,
		settings,
		suffix.length,
	);
	if (!result.success) {
		const error = result.error;
		if (error.code === "too-long") {
			return result;
		}
		return failure({
			...error,
			data: { attempted: error.data.attempted + suffix },
		});
	}
	return success(result.data + suffix);
}

export function normalize(
	rawFileName: string,
	replacements: Replacement[],
	settings: SafeNameSettings,
): Result<string, NormalizeError> {
	return normalizeWithin(rawFileName, replacements, settings, 0);
}

export const getSafeFoldername = normalize;

/**
 * @param reservedLength Characters of the final name that are not part of the given name, e.g. the file extension.
 */
function normalizeWithin(
	rawFileName: string,
	replacements: Replacement[],
	settings: SafeNameSettings,
	reservedLength: number,
): Result<string, NormalizeError> {
	const limit = settings.maxNameLength;
	const tooLong = () =>
		failure<string, NormalizeError>({
			code: "too-long",
			data: { maxLength: limit },
		});
	// Bounds how far a name may grow between replacements. Names that are only too long in the end are truncated below.
	const growthLimit = Math.max(defaultMaxNameLength, settings.maxNameLength);

	let result = rawFileName;

	if (settings.forceLowercase) {
		result = result.toLocaleLowerCase();
	}

	for (const replacement of replacements) {
		result = replacement.replace(result);
		if (result.length > growthLimit) {
			return tooLong();
		}
	}

	if (settings.trimWhitespace) {
		result = result.trim();
	}

	const availableLength = limit - reservedLength;
	if (result.length > availableLength) {
		if (availableLength < 1) {
			return tooLong();
		}
		result = truncate(result, availableLength);
		if (settings.trimWhitespace) {
			result = result.trim();
		}
	}

	if (result.trim() === "") {
		return failure({ code: "empty", data: { attempted: result } });
	}

	// "." and ".." refer to folders, and a name of only dots looks empty.
	if (/^\.+$/.test(result)) {
		return failure({ code: "only-dots", data: { attempted: result } });
	}

	// A separator would move the file to another folder or escape the vault.
	if (/[/\\]/.test(result)) {
		return failure({
			code: "path-separator",
			data: { attempted: result },
		});
	}

	return success(result);
}

function truncate(text: string, maxLength: number): string {
	const truncated = text.slice(0, maxLength);
	const lastCode = truncated.charCodeAt(truncated.length - 1);
	// Do not leave half of a surrogate pair (e.g. an emoji) at the end.
	if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
		return truncated.slice(0, -1);
	}
	return truncated;
}

export type OriginalNameFormat = "list" | "text";

/**
 * Returns an error message if the property name cannot be used, otherwise undefined.
 */
export function validatePropertyName(name: string): string | undefined {
	if (name.trim() === "") {
		return "The property name must not be empty.";
	}
	return undefined;
}

export function getNewOriginalNameValue(
	existingValue: unknown,
	originalName: string,
	format: OriginalNameFormat,
): Result<string | string[], InsertAliasError> {
	switch (format) {
		case "list":
			return getNewAliases(existingValue, originalName);
		case "text":
			return success(originalName);
	}
}

export function getNewAliases(
	existingAliases: unknown,
	newAlias: string,
): Result<string[], InsertAliasError> {
	let resultingAliases = [];

	if (Array.isArray(existingAliases)) {
		resultingAliases = structuredClone(existingAliases);
	} else if (
		typeof existingAliases === "undefined" ||
		existingAliases === null
	) {
		resultingAliases = [];
	} else {
		return failure({
			code: "not-array",
			data: {
				type: typeof existingAliases,
				// JSON.stringify can throw an exception when its input contains circular references or is a BigInt. I assume that those cannot happen in a frontmatter field.
				content: JSON.stringify(existingAliases),
			},
		});
	}

	// Prevent duplicate aliases
	if (!resultingAliases.includes(newAlias)) {
		resultingAliases.push(newAlias);
	}

	return success(resultingAliases);
}

export type InsertAliasError = {
	code: "not-array";
	data: { type: string; content: string };
};
