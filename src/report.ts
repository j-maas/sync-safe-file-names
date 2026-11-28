import { TFile } from "obsidian";
import { Path } from "./utils/path";
import { getSafeFilename, SafeNameSettings } from "./safe-name";
import { PathMap } from "./utils/pathMap";
import { Replacement } from "./replacement";

export async function getRenameReport(
	allFiles: TFile[],
	replacements: Replacement[],
	safeNameSettings: SafeNameSettings,
): Promise<string> {
	const { filesToRename, conflictingFiles, invalidFiles } =
		await getFilesToRename(allFiles, replacements, safeNameSettings);

	const totalUnsafeFiles = filesToRename.length + conflictingFiles.length;
	const invalidNote =
		invalidFiles.length === 0
			? ""
			: `\n\n${invalidFiles.length} files were skipped because your replacement rules would produce an unusable name (empty, too long, or containing a path separator) for them:\n${invalidFiles.map((file) => `- [[${file.path}]]`).join("\n")}`;
	if (totalUnsafeFiles === 0) {
		return "All files are already sync-safe." + invalidNote;
	}

	conflictingFiles.sort((left, right) =>
		left.file.path.localeCompare(right.file.path),
	);
	filesToRename.sort((left, right) =>
		left.file.path.localeCompare(right.file.path),
	);

	const conflictCount = conflictingFiles.length;

	let summary = `${totalUnsafeFiles} files should be renamed to be sync-safe:`;
	if (conflictCount > 0) {
		summary = `${totalUnsafeFiles} files should be renamed to be sync-safe, but ${conflictCount} of these cannot be renamed due to an existing file:`;
	}

	const tableHeading =
		"| Current name | Problem | Safe name |\n|---|---|---|";
	const conflictTableRows = conflictingFiles.map((entry) => {
		return `| [[${entry.file.path}\\|${entry.file.name}]] | Cannot rename, already exists: [[${entry.conflictingPath.toRelativeString()}]] | ${entry.safeName} |`;
	});
	const renameTableRows = filesToRename.map((entry) => {
		return `| [[${entry.file.path}\\|${entry.file.name}]] | Name is not sync-safe | ${entry.safeName} |`;
	});

	const tableRows = conflictTableRows.concat(renameTableRows);

	return `${summary}\n\n${tableHeading}\n${tableRows.join("\n")}${invalidNote}`;
}

export async function getFilesToRename(
	allFiles: TFile[],
	replacements: Replacement[],
	safeNameSettings: SafeNameSettings,
): Promise<FileRenameResult> {
	const pathMap = PathMap.fromFiles(allFiles);

	let filesToRename: FileRenameInfo[] = [];
	let conflictingFiles: FileConflictInfo[] = [];
	const invalidFiles: TFile[] = [];

	allFiles.forEach((file) => {
		const safeNameResult = getSafeFilename(
			file,
			replacements,
			safeNameSettings,
		);
		if (!safeNameResult.success) {
			invalidFiles.push(file);
			return;
		}
		const safeName = safeNameResult.data;
		const isAlreadySafe = file.name === safeName;

		if (isAlreadySafe) {
			return;
		}

		const newPath = Path.forRenamedFile(file, safeName);
		const conflictingPath = pathMap.getRenameConflictPath({
			currentPath: Path.fromFile(file),
			newPath,
		});
		if (conflictingPath === undefined) {
			filesToRename.push({
				safeName,
				file,
			});
		} else {
			conflictingFiles.push({
				safeName,
				file,
				conflictingPath,
			});
		}
	});

	return {
		filesToRename,
		conflictingFiles,
		invalidFiles,
		pathMap,
	};
}

export type FileRenameResult = {
	filesToRename: FileRenameInfo[];
	conflictingFiles: FileConflictInfo[];
	/** Files for which the replacement rules produce no usable name. */
	invalidFiles: TFile[];
	pathMap: PathMap;
};

export type FileRenameInfo = {
	safeName: string;
	file: TFile;
};

export type FileConflictInfo = FileRenameInfo & {
	conflictingPath: Path;
};
