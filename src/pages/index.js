import React, { useEffect, useState } from "react";
import { Redirect } from "@docusaurus/router";
import { readStoredLanguage } from "@site/src/components/DocsLanguageSelect";

// Open the docs in the last language the reader used (#284).
export default function Home() {
	const [target, setTarget] = useState(null);

	useEffect(() => {
		setTarget(readStoredLanguage() === "es" ? "/docs-es/intro" : "/docs/intro");
	}, []);

	return target ? <Redirect to={target} /> : null;
}
