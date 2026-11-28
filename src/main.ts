import {
	App,
	ButtonComponent,
	Editor,
	EventRef,
	Modal,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
	TAbstractFile,
	TFile,
	TFolder,
} from "obsidian";
import { failure, Result, success } from "./utils/result";
import {
	getNewOriginalNameValue,
	validatePropertyName,
	InsertAliasError,
	OriginalNameFormat,
	SafeNameSettings,
	getSafeFoldername,
	getSafeFilename,
	describeNormalizeError,
	NormalizeError,
} from "./safe-name";
import { FileRenameInfo, getFilesToRename, getRenameReport } from "./report";
import { Path } from "./utils/path";
import {
	buildReplacements,
	defaultMaxNameLength,
	migrateLoadedSettings,
	SyncSafeSettings,
} from "./settings";
import {
	LiteralReplacement,
	LiteralReplacementSerialized,
	RegexReplacement,
	RegexReplacementSerialized,
	Replacement,
	ReplacementSerialized,
} from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";
import { assertNever } from "./utils/assertNever";
import * as z from "zod";

const renameAllCommandName = "Rename all files to be sync-safe";
const reportCommandName = "Insert report of all unsafe file names";

export default class SyncSafePlugin extends Plugin {
	settings: SyncSafeSettings;
	automaticRenameCallbacks: EventRef[];
	/** Target paths of renames started by this plugin. */
	private pathsBeingRenamed = new Set<string>();

	async onload() {
		await this.loadSettings();
		this.automaticRenameCallbacks = [];

		this.addCommand({
			id: "rename-all-sync-safe",
			name: renameAllCommandName,
			callback: () => {
				this.triggerRenamingAllFiles().catch(console.error);
			},
		});

		this.addCommand({
			id: "report-all",
			name: reportCommandName,
			editorCallback: (editor) => {
				this.generateReport(editor).catch(console.error);
			},
		});

		this.addCommand({
			id: "rename-single-sync-safe",
			name: "Rename current file to be sync-safe",
			editorCheckCallback: (checking, _, view) => {
				if (checking) {
					return view.file !== null;
				} else if (view.file !== null) {
					this.renameSingleFile(view.file)
						.then((result) => {
							this.giveNoticeAboutResult(result);
						})
						.catch(console.error);
				} else {
					new Notice(`Could not find an active file to rename.`);
				}
			},
		});

		this.addSettingTab(new SyncSafeSettingTab(this.app, this));

		if (this.settings.renameAutomatically) {
			this.registerAutomaticRenaming();
		}
	}

	registerAutomaticRenaming() {
		// Obsidian fires the `create` event for every file on startup. Therefore, we should only register after the layout is ready, according to https://docs.obsidian.md/Plugins/Guides/Optimizing+plugin+load+time#Option+B.+Register+the+handler+once+the+layout+is+ready.
		this.app.workspace.onLayoutReady(() => {
			const callbacks = [
				this.app.vault.on(
					"create",
					(file) => this.onCreate(file),
					this,
				),
				this.app.vault.on(
					"rename",
					(file) => this.onRename(file),
					this,
				),
			];
			callbacks.forEach((callback) => this.registerEvent(callback));
			this.automaticRenameCallbacks = callbacks;
		});
	}

	unregisterAutomaticRenaming() {
		this.automaticRenameCallbacks.forEach((callback) =>
			this.app.vault.offref(callback),
		);
		this.automaticRenameCallbacks = [];
	}

	updateRenameCallbacks() {
		if (
			this.settings.renameAutomatically &&
			this.automaticRenameCallbacks.length === 0
		) {
			this.registerAutomaticRenaming();
		} else if (
			!this.settings.renameAutomatically &&
			this.automaticRenameCallbacks.length > 0
		) {
			this.unregisterAutomaticRenaming();
		}
	}

	onunload() {}

	async loadSettings() {
		const loaded: unknown = await this.loadData();
		this.settings = migrateLoadedSettings(loaded);
	}

	async saveSettings() {
		const serialized = z.encode(SyncSafeSettings, this.settings);
		await this.saveData(serialized);
	}

	onCreate(file: TAbstractFile) {
		window.setTimeout(() => {
			this.renameSingleFileSilently(file).catch(console.error);
		}, 100);
	}

	async onRename(file: TAbstractFile) {
		// Renames done by this plugin must not trigger another rename. With non-idempotent rules (e.g. `a` → `aa`) the result is never "safe", which would loop forever.
		if (this.pathsBeingRenamed.has(file.path)) {
			return;
		}
		await this.renameSingleFileSilently(file);
	}

	async renameSingleFileSilently(file: TAbstractFile) {
		const result = await this.renameSingleFile(file);
		this.giveNoticeAboutResult(result, false);
	}

	giveNoticeAboutResult(
		result: Result<RenameResult, RenameError>,
		noticeWhenAlreadySafe = true,
	) {
		if (result.success) {
			if (result.data.alreadySafe && noticeWhenAlreadySafe) {
				shortNotice(`File name was already sync-safe.`);
				return;
			}

			if (!result.data.alreadySafe) {
				if (result.data.aliasError === undefined) {
					shortNotice(`Renamed file to be sync-safe.`);
				} else {
					longNotice(
						`Renamed file to be sync-safe, but could not safely update the property "${this.settings.originalNameProperty.trim()}": Instead of a list it is a ${result.data.aliasError.data.type} containing '${result.data.aliasError.data.content}'.`,
					);
				}
			}
		} else {
			if (result.error.code === "invalidProperty") {
				longNotice(
					`Sync-safe: Did not rename the file, because the setting for keeping the original name is invalid: ${result.error.message} Fix it in the plugin settings.`,
				);
			} else if (result.error.code === "invalidName") {
				longNotice(
					`Sync-safe: Did not rename file because the replacement rules would produce a name that ${describeNormalizeError(result.error.data.reason)}. Please check your replacement rules.`,
				);
			} else if (result.error.code === "alreadyExists") {
				longNotice(
					`Sync-safe: Could not rename file to "${result.error.data.safeName}" because that file already exists.`,
				);
			} else {
				longNotice(
					`Sync-safe: Could not rename file to "${result.error.data.safeName}" because of an error: ${result.error.message}`,
				);
			}
		}
	}

	async generateReport(editor: Editor) {
		const allFiles = this.app.vault.getFiles();
		const report = await getRenameReport(
			allFiles,
			this.getReplacements(),
			this.getSafeNameSettings(),
		);

		editor.replaceRange(report, editor.getCursor());
	}

	getReplacements(): Replacement[] {
		try {
			return buildReplacements(this.settings);
		} catch (error) {
			longNotice(
				"Sync-safe: There is an unexpected error with your settings.",
			);
			throw error;
		}
	}

	async triggerRenamingAllFiles() {
		const allFiles = this.app.vault.getFiles();
		const { filesToRename, conflictingFiles, invalidFiles } =
			await getFilesToRename(
				allFiles,
				this.getReplacements(),
				this.getSafeNameSettings(),
			);

		if (invalidFiles.length > 0) {
			longNotice(
				`Sync-safe: ${invalidFiles.length} file(s) are skipped because your replacement rules would produce an unusable name for them. Please check your replacement rules.`,
			);
		}

		if (filesToRename.length === 0) {
			shortNotice(`All file names are already sync-safe.`);
			return;
		}

		const conflictCount = conflictingFiles.length;

		new ConfirmRenameAllModal(
			this.app,
			filesToRename.length,
			conflictCount,
			() => {
				this.renameAllFiles(filesToRename).catch(console.error);
			},
		).open();
	}

	async renameAllFiles(filesToRename: FileRenameInfo[]) {
		const results = await Promise.all(
			filesToRename.map(async (entry) => {
				const newPath = Path.forRenamedFile(entry.file, entry.safeName);
				return this.moveFile(entry.file, newPath);
			}),
		);

		let successes = 0;
		let failures = 0;
		results.forEach((result) => {
			if (result.success) {
				successes += 1;
			} else {
				failures += 1;
			}
		});

		if (failures === 0) {
			shortNotice(`Successfully renamed ${successes} file(s).`);
		} else {
			longNotice(
				`Failed to rename ${failures} file(s). Successfully renamed ${successes} file(s).`,
			);
		}
	}

	async renameSingleFile(
		file: TAbstractFile,
	): Promise<Result<RenameResult, RenameError>> {
		const names = this.extractNamesFromAbstractFile(file);
		if (!names.success) {
			return failure({
				code: "invalidName",
				data: { reason: names.error },
			});
		}
		const { previousName, safeName } = names.data;

		if (previousName === safeName) {
			return success({ alreadySafe: true, previousName });
		} else {
			const newPath = Path.forRenamedFile(file, safeName);

			const keepOriginalName =
				file instanceof TFile && this.settings.addOriginalAlias;
			if (keepOriginalName) {
				// Abort before touching the file, so that the user can fix the setting.
				const propertyError = validatePropertyName(
					this.settings.originalNameProperty,
				);
				if (propertyError !== undefined) {
					return failure({
						code: "invalidProperty",
						message: propertyError,
					});
				}
			}

			let aliasError: InsertAliasError | undefined;
			if (file instanceof TFile && keepOriginalName) {
				const result = await this.setOriginalName(file, file.basename);
				if (!result.success) {
					aliasError = result.error;
				}
			}
			const result = await this.moveFile(file, newPath);
			if (result.success) {
				return success({
					alreadySafe: false,
					aliasError,
					previousName,
					safeName,
				});
			} else if (result.error.code === "alreadyExists") {
				return failure({
					code: "alreadyExists",
					data: { safeName },
					message: result.error.message,
				});
			} else {
				return failure({
					code: "unspecified",
					data: { safeName },
					message: result.error.message,
				});
			}
		}
	}

	extractNamesFromAbstractFile(
		file: TAbstractFile,
	): Result<{ previousName: string; safeName: string }, NormalizeError> {
		if (file instanceof TFolder) {
			let previousName = file.name;

			const safeName = getSafeFoldername(
				file.name,
				this.getReplacements(),
				this.getSafeNameSettings(),
			);
			if (!safeName.success) {
				return safeName;
			}

			return success({ previousName, safeName: safeName.data });
		} else if (file instanceof TFile) {
			const previousName = file.name;

			const safeName = getSafeFilename(
				file,
				this.getReplacements(),
				this.getSafeNameSettings(),
			);
			if (!safeName.success) {
				return safeName;
			}

			return success({ previousName, safeName: safeName.data });
		} else {
			throw new Error(
				"Unknown file type. File is neither folder nor file.",
			);
		}
	}

	getSafeNameSettings(): SafeNameSettings {
		return {
			forceLowercase: this.settings.forceLowercase,
			trimWhitespace: this.settings.trimWhitespace,
			maxNameLength: this.settings.maxNameLength,
		};
	}

	async moveFile(
		file: TAbstractFile,
		newPath: Path,
	): Promise<Result<boolean, MoveFileError>> {
		const target = newPath.toRelativeString();
		this.pathsBeingRenamed.add(target);
		try {
			await this.app.fileManager.renameFile(file, target);
			return success(true);
		} catch (e) {
			if (e instanceof Error) {
				return failure({ code: "alreadyExists", message: e.message });
			} else {
				throw e;
			}
		} finally {
			this.pathsBeingRenamed.delete(target);
		}
	}

	async setOriginalName(
		file: TFile,
		originalName: string,
	): Promise<Result<void, InsertAliasError>> {
		const property = this.settings.originalNameProperty.trim();
		const format = this.settings.originalNameFormat;
		let error: InsertAliasError | undefined;
		await this.app.fileManager.processFrontMatter(
			file,
			(frontmatter: Record<string, unknown>) => {
				const result = getNewOriginalNameValue(
					frontmatter[property],
					originalName,
					format,
				);
				if (result.success) {
					frontmatter[property] = result.data;
				} else {
					error = result.error;
				}
			},
		);
		if (error === undefined) {
			return success(undefined);
		} else {
			return failure(error);
		}
	}
}

type RenameResult = {
	alreadySafe: boolean;
	aliasError?: InsertAliasError;
	previousName: string;
	newName?: string;
};

type MoveFileError = { code: "alreadyExists"; message?: string };

type RenameError =
	| { code: "invalidProperty"; message: string }
	| {
			code: "invalidName";
			data: { reason: NormalizeError };
			message?: string;
	  }
	| { code: "alreadyExists"; data: { safeName: string }; message?: string }
	| { code: "unspecified"; data: { safeName: string }; message?: string };

class SyncSafeSettingTab extends PluginSettingTab {
	plugin: SyncSafePlugin;

	constructor(app: App, plugin: SyncSafePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	describeOriginalNameSetting(): string {
		const { originalNameProperty, originalNameFormat } =
			this.plugin.settings;
		const property = originalNameProperty.trim();
		const prefix = "If active, when a file name is rewritten,";

		if (originalNameFormat === "text") {
			return `${prefix} sets "${property}" to the original name, replacing its current value.`;
		} else if (property === "aliases") {
			// Only Obsidian's own aliases property makes the name usable for links.
			return `${prefix} adds the original name to the list in "aliases", so that it can still be used to link to the file.`;
		} else {
			return `${prefix} adds the original name to the list in "${property}".`;
		}
	}

	getSettingDefinitions(): SettingDefinitionItem<keyof SyncSafeSettings>[] {
		return [
			{
				type: "group",
				heading: "Invalid settings",
				visible: () =>
					this.plugin.settings.previousSettings !== undefined,
				items: [
					{
						name: "Previous settings",
						desc: "The settings I loaded were not valid and I have used default settings above. This is probably a bug. Your previous settings are listed here so you can try to manually set them again.",
						render: (setting) => {
							setting.addTextArea((textarea) => {
								textarea
									.setValue(
										JSON.stringify(
											this.plugin.settings
												.previousSettings,
											undefined,
											2,
										),
									)
									.inputEl.setAttr("rows", 4);
							});
						},
					},
					{
						name: "Delete",
						desc: "After you have reinstated your settings, delete this; there is nothing else you can do with it.",
						render: (setting) => {
							setting.addButton((button) =>
								button
									.setButtonText("Delete")
									.setDestructive()
									.setCta()
									.onClick(async () => {
										this.plugin.settings.previousSettings =
											undefined;
										await this.plugin.saveSettings();
										this.update();
									}),
							);
						},
					},
				],
			},
			{
				type: "group",
				heading: "Renaming",
				items: [
					{
						name: "Rename automatically",
						desc: "If active, all new files will be renamed automatically.",
						render: (setting) => {
							setting.addToggle((toggle) =>
								toggle
									.setValue(
										this.plugin.settings
											.renameAutomatically,
									)
									.onChange(async (value) => {
										this.plugin.settings.renameAutomatically =
											value;
										await this.plugin.saveSettings();

										this.plugin.updateRenameCallbacks();
									}),
							);
						},
					},
					{
						name: "Keep original name",
						desc: this.describeOriginalNameSetting(),
						render: (setting) => {
							let configureButton: ButtonComponent;
							setting
								.addButton((button) => {
									configureButton = button;
									button
										.setButtonText("Configure")
										.onClick(() => {
											new ConfigureOriginalNameModal(
												this.app,
												this.plugin,
												() => {
													setting.setDesc(
														this.describeOriginalNameSetting(),
													);
												},
											).open();
										});
									button.buttonEl.toggle(
										this.plugin.settings.addOriginalAlias,
									);
								})
								.addToggle((toggle) =>
									toggle
										.setValue(
											this.plugin.settings
												.addOriginalAlias,
										)
										.onChange(async (value) => {
											this.plugin.settings.addOriginalAlias =
												value;
											await this.plugin.saveSettings();
											configureButton.buttonEl.toggle(
												value,
											);
										}),
								);
						},
					},
				],
			},
			{
				type: "list",
				heading: "Recommended replacements",
				desc: "These are the recommended replacements to make your files sync-safe. You choose which of these you want to toggle on.",
				items: this.plugin.settings.systemReplacements.map(
					(replSettings) => {
						return {
							name: replSettings.name,
							render: (setting) => {
								setting
									.setDesc(
										getDescWithInput({
											beforeChars:
												"If active, replaces any ",
											input: getCharsFragment(
												replSettings.replacement.replacement.characters.unpack(),
											),
											afterChars:
												" with what you enter in the textbox. If it is empty, they are removed.",
										}),
									)
									.addText((text) => {
										text.setValue(
											replSettings.replacement.replacement
												.replacement,
										).onChange(async (value) => {
											const index =
												this.plugin.settings.systemReplacements.findIndex(
													(r) =>
														r.id ===
														replSettings.id,
												);
											this.plugin.settings.systemReplacements[
												index
											].replacement.replacement.replacement =
												value;

											await this.plugin.saveSettings();
											this.update();
										});
									})
									.addToggle((toggle) =>
										toggle
											.setValue(replSettings.active)
											.onChange(async (value) => {
												const index =
													this.plugin.settings.systemReplacements.findIndex(
														(r) =>
															r.id ===
															replSettings.id,
													);
												this.plugin.settings.systemReplacements[
													index
												].active = value;

												await this.plugin.saveSettings();
												this.update();
											}),
									);
							},
						};
					},
				),
			},
			{
				type: "list",
				heading: "Custom replacements",
				desc: "Add your own replacements. First, the active recommended replacements run. Then your active custom replacements run in the order they are here.",
				emptyState: "No custom replacements yet.",
				addItem: {
					name: "Add replacement",
					action: () =>
						new EditReplacementModal(
							this.app,
							"",
							undefined,
							async (result) => {
								this.plugin.settings.customReplacements.push({
									replacement: result.replacement,
									name: result.name,
									active: true,
								});
								await this.plugin.saveSettings();
								this.update();
							},
						).open(),
				},
				// eslint-disable-next-line @typescript-eslint/no-misused-promises -- The official documentation calls for this: https://docs.obsidian.md/Plugins/User+interface/Settings#Lists
				onReorder: async (oldIndex, newIndex) => {
					const replacements =
						this.plugin.settings.customReplacements;

					let [moved] = replacements.splice(oldIndex, 1);
					replacements.splice(newIndex, 0, moved);

					await this.plugin.saveSettings();
					this.update();
				},
				// eslint-disable-next-line @typescript-eslint/no-misused-promises -- The official documentation calls for this: https://docs.obsidian.md/Plugins/User+interface/Settings#Lists
				onDelete: async (index) => {
					this.plugin.settings.customReplacements.splice(index, 1);
					await this.plugin.saveSettings();
					this.update();
				},
				items: this.plugin.settings.customReplacements.map(
					(replSetting, index) => {
						return {
							name: replSetting.name,
							render: (setting) => {
								setting
									.setDesc(
										getReplacementDescription(
											replSetting.replacement,
										),
									)
									.addToggle((toggle) =>
										toggle
											.setValue(
												this.plugin.settings
													.customReplacements[index]
													.active,
											)
											.onChange((value) => {
												this.plugin.settings.customReplacements[
													index
												].active = value;
											}),
									)
									.addButton((button) =>
										button
											.setButtonText("Edit")
											.onClick(async () => {
												new EditReplacementModal(
													this.app,
													replSetting.name,
													replSetting.replacement,
													async (result) => {
														const entry =
															this.plugin.settings
																.customReplacements[
																index
															];
														entry.replacement =
															result.replacement;
														entry.name =
															result.name;

														await this.plugin.saveSettings();
														this.update();
													},
												).open();
											}),
									);
							},
						};
					},
				),
			},
			{
				type: "group",
				heading: "Cleaning up",
				items: [
					{
						name: "Lowercase",
						desc: "If active, converts all uppercase letters to lowercase. This happens before the replacements below are applied, so replacements only see lowercase letters.",
						control: { type: "toggle", key: "forceLowercase" },
					},
					{
						name: "Trim whitespace",
						desc: "If active, ensures there are no spaces or similar at the start and end of the name.",
						control: { type: "toggle", key: "trimWhitespace" },
					},
					{
						name: "Maximum name length",
						desc: `File names, including file extensions, are kept within this limit. If a name is longer, characters at the end of the name (before the file extension) are dropped. ${defaultMaxNameLength} is recommended for operating system compatibility.`,
						render: (setting) => {
							setting.addText((text) => {
								text.inputEl.type = "number";
								text.inputEl.min = "1";
								text.inputEl.step = "1";
								text.setValue(
									String(this.plugin.settings.maxNameLength),
								).onChange(async (value) => {
									const parsed = Number(value);
									const isValid =
										value.trim() !== "" &&
										Number.isInteger(parsed) &&
										parsed >= 1;
									text.inputEl.toggleClass(
										"mod-warning",
										!isValid,
									);
									if (!isValid) {
										return;
									}
									this.plugin.settings.maxNameLength = parsed;
									await this.plugin.saveSettings();
								});
							});
						},
					},
				],
			},
		];
	}
}

function getReplacementDescription(
	repl: ReplacementSerialized,
): DocumentFragment {
	switch (repl.kind) {
		case "literal":
			return getLiteralDescription(repl.replacement);
		case "regex":
			return getRegexDescription(repl.replacement);
		default:
			return assertNever(repl);
	}
}

function getReplacementInput(repl: ReplacementSerialized): string {
	switch (repl.kind) {
		case "literal":
			return repl.replacement.characters.unpack();
		case "regex":
			return repl.replacement.regex;
		default:
			return assertNever(repl);
	}
}

function getLiteralDescription(
	repl: LiteralReplacementSerialized,
): DocumentFragment {
	const chars = getCharsFragment(repl.characters.unpack());
	return getDesc("any", chars, repl.replacement);
}

function getRegexDescription(
	repl: RegexReplacementSerialized,
): DocumentFragment {
	const regex = getInputFragment(repl.regex);
	return getDesc("any match of", regex, repl.replacement);
}

function getDesc(
	matchPhrase: string,
	input: DocumentFragment,
	replacement: string,
): DocumentFragment {
	if (replacement.length === 0) {
		return getDescWithInput({
			beforeChars: `If active, removes ${matchPhrase} `,
			input,
			afterChars: ".",
		});
	} else {
		return getDescWithInputAndRepl({
			beforeChars: `If active, replaces ${matchPhrase} `,
			input,
			betweenCharsAndReplacement: " with ",
			replacement: replacement,
			afterReplacement: ".",
		});
	}
}

function getDescWithInput(text: {
	beforeChars: string;
	input: DocumentFragment;
	afterChars: string;
}): DocumentFragment {
	const descriptionFragment = createFragment();
	descriptionFragment.appendText(text.beforeChars);
	descriptionFragment.appendChild(text.input);
	descriptionFragment.appendText(text.afterChars);

	return descriptionFragment;
}

function getDescWithInputAndRepl(text: {
	beforeChars: string;
	input: DocumentFragment;
	betweenCharsAndReplacement: string;
	replacement: string;
	afterReplacement: string;
}): DocumentFragment {
	const descriptionFragment = createFragment();
	descriptionFragment.appendText(text.beforeChars);
	descriptionFragment.appendChild(text.input);
	descriptionFragment.appendText(text.betweenCharsAndReplacement);
	descriptionFragment.append(getInputFragment(text.replacement));
	descriptionFragment.appendText(text.afterReplacement);

	return descriptionFragment;
}

function getCharsFragment(characters: string): DocumentFragment {
	// We want to split by graphemes to treat e.g. emojis as a single unit.
	const segmenter = new Intl.Segmenter(undefined, {
		granularity: "grapheme",
	});
	const chars = Array.from(segmenter.segment(characters), (s) => s.segment);

	const charsFragement = createFragment();

	const maxCharsToDisplay = 10;
	chars.slice(0, maxCharsToDisplay).forEach((character) => {
		charsFragement.append(
			createSpan({ cls: "sync-safe-character", text: character }),
		);
	});

	if (chars.length > maxCharsToDisplay) {
		const difference = chars.length - maxCharsToDisplay;
		charsFragement.appendText(` +${difference} more`);
	}

	return charsFragement;
}

function getInputFragment(replacement: string): DocumentFragment {
	const replFragment = createFragment();
	replFragment.createSpan({
		cls: "sync-safe-input",
		text: replacement,
	});
	return replFragment;
}

type ReplacementMode = "literal" | "regex";

const modeCopy: Record<
	ReplacementMode,
	{
		modeDesc: () => string | DocumentFragment;
		inputName: string;
		inputDesc: string;
		inputCls: string | undefined;
		replacementDesc: string;
		emptyInputError: string;
	}
> = {
	literal: {
		modeDesc: () =>
			"Replace a list of characters. Recommended for simplicity.",
		inputName: "Characters",
		inputDesc: "The characters to replace.",
		inputCls: undefined,
		replacementDesc:
			"What each character will be replaced by. If empty, each character will be removed.",
		emptyInputError:
			"Characters cannot be empty, you need to add at least one character.",
	},
	regex: {
		modeDesc: () => {
			const fragment = createFragment();
			fragment.createEl("a", {
				text: "Regular expressions",
				href: "https://en.wikipedia.org/wiki/Regular_expression",
			});
			fragment.appendText(
				" are only recommended if you know what they are and need the extra capabilities they offer.",
			);
			return fragment;
		},
		inputName: "Regular expression",
		inputDesc:
			"Applied to the whole name, replacing every match. Written without slashes or flags.",
		inputCls: "sync-safe-regex-input",
		replacementDesc:
			"What each match will be replaced by. If empty, each match will be removed. Use $1, $2, … to insert capture groups.",
		emptyInputError: "The regex cannot be empty.",
	},
};

class EditReplacementModal extends Modal {
	constructor(
		app: App,
		private readonly name: string,
		private readonly replacement: ReplacementSerialized | undefined,
		private readonly onConfirm: (result: {
			name: string;
			replacement: ReplacementSerialized;
		}) => Promise<void>,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle(
			this.replacement === undefined
				? "Add replacement"
				: "Edit replacement",
		);

		let name = this.name;
		let mode: ReplacementMode = this.replacement?.kind ?? "literal";
		// Shared across modes, so switching the mode keeps what was typed.
		let input =
			this.replacement === undefined
				? ""
				: getReplacementInput(this.replacement);
		let replacement = this.replacement?.replacement.replacement ?? "";

		const render = () => {
			const copy = modeCopy[mode];
			this.contentEl.empty();

			new Setting(this.contentEl)
				.setName("Name")
				.setDesc(
					"Optional, to help you remember what the replacement does.",
				)
				.addText((text) => {
					text.setValue(name).onChange((value) => {
						name = value;
					});
				});

			new Setting(this.contentEl)
				.setName("Match by")
				.setDesc(copy.modeDesc())
				.addDropdown((dropdown) => {
					dropdown
						.addOption("literal", "Characters")
						.addOption("regex", "Regular expression")
						.setValue(mode)
						.onChange((value) => {
							mode = value as ReplacementMode;
							render();
						});
				});

			const inputSetting = new Setting(this.contentEl)
				.setName(copy.inputName)
				.setDesc(copy.inputDesc)
				.addText((text) => {
					text.setValue(input).onChange((value) => {
						input = value;
						inputSetting.setErrorMessage(null);
					});
					if (copy.inputCls !== undefined) {
						text.inputEl.addClass(copy.inputCls);
					}
				});

			new Setting(this.contentEl)
				.setName("Replacement")
				.setDesc(copy.replacementDesc)
				.addText((text) => {
					text.setValue(replacement).onChange((value) => {
						replacement = value;
					});
				});

			new Setting(this.contentEl)
				.addButton((button) =>
					button.setButtonText("Cancel").onClick(() => this.close()),
				)
				.addButton((button) =>
					button
						.setButtonText(
							this.replacement === undefined ? "Add" : "Save",
						)
						.setCta()
						.onClick(async () => {
							let repl: ReplacementSerialized;
							if (mode === "regex") {
								const replResult = RegexReplacement.from(
									input,
									replacement,
								);
								if (!replResult.success) {
									inputSetting.setErrorMessage(
										replResult.error.code === "empty-regex"
											? copy.emptyInputError
											: `The regex is invalid: ${replResult.error.data.error}`,
									);
									return;
								}
								repl = {
									kind: "regex",
									replacement: replResult.data.serialize(),
								};
							} else {
								const charResult =
									NonEmptyString.fromString(input);
								if (!charResult.success) {
									inputSetting.setErrorMessage(
										copy.emptyInputError,
									);
									return;
								}
								repl = {
									kind: "literal",
									replacement: LiteralReplacement.from(
										charResult.data,
										replacement,
									).serialize(),
								};
							}

							await this.onConfirm({ name, replacement: repl });
							this.close();
						}),
				);
		};

		render();
	}
}

class ConfigureOriginalNameModal extends Modal {
	constructor(
		app: App,
		private readonly plugin: SyncSafePlugin,
		private readonly onSaved: () => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle("Where to keep the original name");

		let property = this.plugin.settings.originalNameProperty;
		let format = this.plugin.settings.originalNameFormat;
		let saveButton: ButtonComponent | undefined;

		const propertySetting = new Setting(this.contentEl)
			.setName("Property name")
			.addText((text) => {
				text.setValue(property).onChange((value) => {
					property = value;
					refresh();
				});
			});

		const formatSetting = new Setting(this.contentEl)
			.setName("Save as")
			.addDropdown((dropdown) => {
				dropdown
					.addOption("list", "List")
					.addOption("text", "Text")
					.setValue(format)
					.onChange((value) => {
						format = value as OriginalNameFormat;
						refresh();
					});
			});

		const refresh = () => {
			const error = validatePropertyName(property);
			propertySetting.setDesc(
				error ?? "The frontmatter property to write to.",
			);
			propertySetting.descEl.toggleClass(
				"mod-warning",
				error !== undefined,
			);
			saveButton?.setDisabled(error !== undefined);

			const name = property.trim() || "the property";
			formatSetting.setDesc(
				format === "list"
					? `Adds the original name to the existing entries in ${name}.`
					: `Sets ${name} to the original name, replacing its current value.`,
			);
		};

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText("Cancel").onClick(() => this.close()),
			)
			.addButton((button) => {
				saveButton = button;
				button
					.setButtonText("Save")
					.setCta()
					.onClick(async () => {
						if (validatePropertyName(property) !== undefined) {
							return;
						}
						this.plugin.settings.originalNameProperty =
							property.trim();
						this.plugin.settings.originalNameFormat = format;
						await this.plugin.saveSettings();
						this.onSaved();
						this.close();
					});
			});

		refresh();
	}
}

class ConfirmRenameAllModal extends Modal {
	constructor(
		app: App,
		private readonly renameCount: number,
		private readonly confliceCount: number,
		private readonly onConfirm: () => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle("Rename all files to be sync-safe?");

		const fileCountDisplay =
			this.renameCount === 1 ? "1 file" : `${this.renameCount} files`;
		let countInfo = `This will rename ${fileCountDisplay} in your vault so that their names are sync-safe.`;

		if (this.confliceCount > 0) {
			const conflictCountDisplay =
				this.confliceCount === 1
					? "1 file"
					: `${this.confliceCount} files`;
			countInfo += ` ${conflictCountDisplay} will be skipped, because their names conflict with existing files.`;
		}

		this.contentEl.createEl("p", {
			text: countInfo,
		});
		this.contentEl.createEl("p", {
			text: `This cannot be undone. Consider making a backup of your vault first. To preview the affected files, open a new note and run the command '${reportCommandName}' in it.`,
		});

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText("Cancel").onClick(() => this.close()),
			)
			.addButton((button) =>
				button
					.setButtonText("Rename all")
					.setDestructive()
					.setCta()
					.onClick(() => {
						this.onConfirm();
						this.close();
					}),
			);
	}
}

function shortNotice(message: string) {
	new Notice(message, 5000);
}

function longNotice(message: string) {
	new Notice(message, 10_000);
}
