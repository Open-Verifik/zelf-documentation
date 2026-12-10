// @ts-check

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

/**
 * Creating a sidebar enables you to:
 * - create an ordered group of docs
 * - render a sidebar for each doc of that group
 * - provide next/previous navigation
 *
 * The sidebars can be generated from the filesystem, or explicitly defined here.
 *
 * Create as many sidebars as you want.
 *
 * @type {import('@docusaurus/plugin-content-docs').SidebarsConfig}
 */
const sidebars = {
	// Complete sidebar structure matching GitBook organization
	tutorialSidebar: [
		{
			type: "doc",
			id: "intro",
			label: "Welcome to Zelf World",
		},
		{
			type: "category",
			label: "Getting Started",
			collapsible: false,
			items: [
				"getting-started/how-it-works",
				"getting-started/lite-paper",
				"getting-started/zelf-proofs-vs-others",
				"getting-started/privacy-preserving",
				"getting-started/use-cases",
				"getting-started/downloads",
			],
		},
		{
			type: "category",
			label: "TUTORIALS",
			collapsible: false,
			items: ["tutorials/how-to-create-an-account"],
		},
		{
			type: "category",
			label: "Zelf Accounts",
			collapsible: false,
			items: [
				"api/accounts/verify-account",
				"api/accounts/create-account",
				"api/accounts/authenticate",
				"api/accounts/update-account",
				"api/accounts/change-password",
				"api/accounts/delete-account",
			],
		},
		{
			type: "category",
			label: "API Documentation",
			collapsible: false,
			items: [
				{
					type: "category",
					label: "Zelf ID API",
					collapsible: true,
					items: [
						"api/zelf-ids/domains",
						"api/zelf-ids/search",
						"api/zelf-ids/search-by-domain",
						"api/zelf-ids/preview",
						"api/zelf-ids/lease",
						"api/zelf-ids/lease-recovery",
						"api/zelf-ids/lease-offline",
						"api/zelf-ids/preview-zelfproof",
						"api/zelf-ids/decrypt",
						"api/zelf-ids/delete",
						"api/zelf-ids/preview-zelf-id-qr",
						"api/zelf-ids/plans",
						"api/zelf-ids/payment-options",
						"api/zelf-ids/payment-confirmation",
						"api/zelf-ids/coupons",
						"api/zelf-ids/monthly-zns-access-proposal",
						"api/zelf-ids/monthly-access",
						"api/zelf-ids/unit-tests",
					],
				},
				{
					type: "category",
					label: "Zelf Keys API",
					collapsible: true,
					items: [
						"api/zelf-keys/store",
						"api/zelf-keys/list",
						"api/zelf-keys/retrieve",
						"api/zelf-keys/preview",
						"api/zelf-keys/delete",
						"api/zelf-keys/enterprise-vault-proposal",
					],
				},
				{
					type: "category",
					label: "Face Certificates API",
					collapsible: true,
					items: [
						"api/face-certificates/overview",
						"api/face-certificates/root-certificate",
						"api/face-certificates/generate",
						"api/face-certificates/verify",
						"api/face-certificates/encrypt",
						"api/face-certificates/decrypt",
						"api/face-certificates/sign",
						"api/face-certificates/public-key",
						"api/face-certificates/verify-signature",
						"api/face-certificates/verify-signature-with-public-key",
					],
				},
				{
					type: "category",
					label: "zSend API",
					collapsible: true,
					items: [
						"api/zsend/overview",
						"api/zsend/purpose-id",
						"api/zsend/publish-certificate",
						"api/zsend/lookup-certificate",
						"api/zsend/pin-blob",
						"api/zsend/create-envelope",
						"api/zsend/list-envelopes",
						"api/zsend/get-envelope",
					],
				},
				{
					type: "category",
					label: "Inheritances",
					collapsible: true,
					items: ["api/inheritances/lit-network-migration-proposal"],
				},
				{
					type: "category",
					label: "Licenses API",
					collapsible: true,
					items: [
						"api/licenses/license-object",
						"api/licenses/get-licenses",
						"api/licenses/get-my-license",
						"api/licenses/create-license",
						"api/licenses/delete-license",
					],
				},
				{
					type: "category",
					label: "Blogs API",
					collapsible: true,
					items: ["api/blogs/list-blogs", "api/blogs/get-blogs-by-language", "api/blogs/get-blog-by-slug"],
				},
				{
					type: "category",
					label: "App Version API",
					collapsible: true,
					items: ["api/app-version"],
				},
			],
		},
		{
			type: "category",
			label: "Offline Version",
			collapsible: false,
			items: ["zns/offline/decryption"],
		},
		// {
		// 	type: "category",
		// 	label: "Online Version",
		// 	collapsible: false,
		// 	items: [
		// 		"zns/online/retrieve-public-key",
		// 		"zns/online/create-session",
		// 		"zns/online/lease-a-zelf-name",
		// 		"zns/online/preview-zelfname",
		// 		"zns/online/decrypt-zelfname",
		// 	],
		// },
		{
			type: "category",
			label: "Arweave - AR.IO",
			collapsible: false,
			items: ["zns/arweave/permanent-storage", "zns/arweave/arns"],
		},
		"zns/figma-design",
		{
			type: "category",
			label: "Functions",
			collapsible: false,
			items: ["functions/create-zelfproof", "functions/create-qr-zelfproof", "functions/decrypt-zelfproof", "functions/preview-zelfproof"],
		},
		// Spanish docs are served under the docs-es plugin; not listed here
		{
			type: "category",
			label: "Zelf Legal",
			collapsible: false,
			items: ["legal/team-members", "legal/terms-of-use", "legal/privacy-policy"],
		},
		"verify-partners",
		{
			type: "category",
			label: "Changelog",
			collapsible: false,
			items: [
				"changelog/changelog-index",
				"changelog/2026-08-31-zelf-id-migration-v4",
				"changelog/2025-01-05-transaction-amount-preservation",
			],
		},
	],
};

export default sidebars;
