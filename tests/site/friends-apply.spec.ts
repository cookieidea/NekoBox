import { icons as materialSymbols } from "@iconify-json/material-symbols";
import { expect, type Page, test } from "@playwright/test";
import {
	friendsConfig,
	resolveFriendsApplyOptions,
} from "../../src/config/friendsConfig";
import { siteConfig } from "../../src/config/siteConfig";

/**
 * 友链申请面板（pages/friends.astro -> organisms/FriendApplyPanel.svelte）。
 *
 * 面板是否渲染由 resolveFriendsApplyOptions() 决定：apply.enable 为 false，
 * 或 email / issueUrl 同时为空时返回 null。当前内容仓两者都已配置，
 * 因此测试直接针对渲染后的面板；若换成未配置的内容仓则整组跳过。
 */
const applyOptions = resolveFriendsApplyOptions(friendsConfig);
const SITE_NAME = siteConfig.title;
const FRIENDS_EMAIL = "1761758088@qq.com";

/** 从 Iconify 图标数据里取出 path 的 d 属性，用来识别实际渲染的图标。 */
function iconPath(name: string): string {
	const body = materialSymbols.icons[name]?.body;
	const match = body?.match(/\sd="([^"]+)"/);
	if (!match) throw new Error(`Icon ${name} has no path data`);
	return match[1];
}

const COPY_ICON_PATH = iconPath("content-copy-rounded");
const CHECK_ICON_PATH = iconPath("check-rounded");

/**
 * 面板是 client:visible island。等滚动到面板后 Astro 完成 hydration，
 * 会移除 astro-island 的 ssr 属性；不等待时首次点击可能早于 Svelte 绑定事件。
 */
async function hydratePanel(page: Page): Promise<void> {
	const panel = page.locator(".friend-apply");
	await expect(panel).toBeVisible();
	await panel.scrollIntoViewIfNeeded();
	const island = page.locator(
		'astro-island[component-url*="FriendApplyPanel"]',
	);
	await expect(island).not.toHaveAttribute("ssr", "");
}

test.describe("友链申请面板", () => {
	test.beforeEach(async ({ page }) => {
		test.skip(!applyOptions, "当前内容配置未启用友链申请面板");
		await page.goto("/friends/", { waitUntil: "domcontentloaded" });
		await expect(page.locator(".friend-apply")).toBeVisible();
	});

	test("渲染站点信息、邮箱与 Issue 申请入口", async ({ page }) => {
		const panel = page.locator(".friend-apply");
		await expect(panel.locator("h2")).toBeVisible();
		await expect(panel.locator("h2")).not.toBeEmpty();
		await expect(panel).toContainText(SITE_NAME);
		await expect(panel.locator(".friend-apply__owner-name")).toHaveText(
			SITE_NAME,
		);

		const email = panel.locator(
			`.friend-apply__email a[href="mailto:${FRIENDS_EMAIL}"]`,
		);
		await expect(email).toBeVisible();
		await expect(email).toHaveText(FRIENDS_EMAIL);

		const issue = panel.locator('a[href*="issues/new"]');
		await expect(issue).toHaveCount(1);
		await expect(issue).toBeVisible();
		await expect(issue).toHaveAttribute("target", "_blank");
	});

	test("复制站点名称并切换复制图标", async ({ page, context }) => {
		await context.grantPermissions(["clipboard-read", "clipboard-write"], {
			origin: "http://localhost:4321",
		});
		await hydratePanel(page);

		const copyButton = page
			.locator(".friend-apply__fields .friend-apply__copy")
			.first();
		// 组件里的 Icon 没有 data-icon/class 标识，只能核对实际渲染的 path。
		await expect(copyButton.locator("svg path")).toHaveAttribute(
			"d",
			COPY_ICON_PATH,
		);

		await copyButton.click();

		await expect(copyButton.locator("svg path")).toHaveAttribute(
			"d",
			CHECK_ICON_PATH,
		);
		const clipboardText = await page.evaluate(() =>
			navigator.clipboard.readText(),
		);
		expect(clipboardText).toBe(SITE_NAME);
	});

	test("展示四条友链规则", async ({ page }) => {
		const rules = page.locator(".friend-apply__rules");
		await expect(rules).toBeVisible();
		const items = rules.locator("li");
		await expect(items).toHaveCount(4);
		for (let index = 0; index < 4; index += 1) {
			await expect(items.nth(index)).toBeVisible();
			await expect(items.nth(index)).not.toBeEmpty();
		}
	});
});

test.describe("友链申请面板 Swup 导航", () => {
	test("从首页导航到 /friends/ 后仍正常显示", async ({ page }) => {
		test.skip(!applyOptions, "当前内容配置未启用友链申请面板");
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(
			() =>
				typeof (window as unknown as { swup?: { navigate?: unknown } }).swup
					?.navigate === "function",
		);

		await page.evaluate(() =>
			(
				window as unknown as {
					swup: { navigate: (url: string) => void };
				}
			).swup.navigate("/friends/"),
		);

		await expect(page).toHaveURL(/\/friends\/$/);
		const panel = page.locator(".friend-apply");
		await expect(panel).toHaveCount(1);
		await expect(panel).toBeVisible();
		await expect(panel.locator(".friend-apply__owner-name")).toHaveText(
			SITE_NAME,
		);
		await expect(panel.locator(".friend-apply__email a")).toHaveText(
			FRIENDS_EMAIL,
		);
		await expect(panel.locator('a[href*="issues/new"]')).toHaveCount(1);
	});
});
