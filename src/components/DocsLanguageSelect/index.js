import React, { useEffect } from "react";
import clsx from "clsx";
import { useHistory } from "@docusaurus/router";
import { useActivePlugin, useLayoutDoc } from "@docusaurus/plugin-content-docs/client";
import styles from "./styles.module.css";

// Same targets as the desktop "Language" dropdown in docusaurus.config.js.
const LANGUAGES = [
	{ code: "en", short: "EN", label: "English", pluginId: "default", selectLabel: "Language" },
	{ code: "es", short: "ES", label: "Español", pluginId: "docs-es", selectLabel: "Idioma" },
];

const STORAGE_KEY = "zelf-docs-language";

// Last docs language the reader opened, so "/" (logo, breadcrumb home) keeps it.
export function readStoredLanguage() {
	try {
		return window.localStorage.getItem(STORAGE_KEY);
	} catch {
		return null;
	}
}

function storeLanguage(code) {
	try {
		window.localStorage.setItem(STORAGE_KEY, code);
	} catch {
		// Storage can be unavailable (private mode); the switch still works.
	}
}

// Language switch for the mobile navbar. Below 996px Docusaurus hides the
// navbar items and only lists them inside the hamburger menu, so the
// "Language" dropdown was hard to find on phones (#284). Hidden on desktop.
export default function DocsLanguageSelect({ mobile, className }) {
	const history = useHistory();
	const activePlugin = useActivePlugin({ failfast: false });
	const introPaths = {
		en: useLayoutDoc("intro", "default")?.path,
		es: useLayoutDoc("intro", "docs-es")?.path,
	};

	const onDocsPage = Boolean(activePlugin);
	const current = LANGUAGES.find((language) => language.pluginId === activePlugin?.pluginId) ?? LANGUAGES[0];

	useEffect(() => {
		if (!mobile && onDocsPage) {
			storeLanguage(current.code);
		}
	}, [mobile, onDocsPage, current.code]);

	// The hamburger menu already lists the "Language" dropdown.
	if (mobile) {
		return null;
	}

	const onChange = (event) => {
		const target = introPaths[event.target.value];
		if (target && event.target.value !== current.code) {
			history.push(target);
		}
	};

	return (
		<div className={clsx(styles.languageSelect, className)}>
			<svg className={styles.globe} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
				<path
					fill="none"
					stroke="currentColor"
					strokeWidth="1.8"
					strokeLinecap="round"
					strokeLinejoin="round"
					d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.3 2.4 3.5 5.4 3.5 9s-1.2 6.6-3.5 9c-2.3-2.4-3.5-5.4-3.5-9S9.7 5.4 12 3Z"
				/>
			</svg>
			<span className={styles.code} aria-hidden="true">
				{current.short}
			</span>
			<svg className={styles.chevron} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
				<path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" d="M3 4.5 6 7.5 9 4.5" />
			</svg>
			<select className={styles.select} aria-label={current.selectLabel} value={current.code} onChange={onChange}>
				{LANGUAGES.map((language) => (
					<option key={language.code} value={language.code} lang={language.code}>
						{language.label}
					</option>
				))}
			</select>
		</div>
	);
}
