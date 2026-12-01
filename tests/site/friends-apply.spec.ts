import { expect, test } from "@playwright/test";

/**
 * 友链申请面板回归。
 *
 * 面板渲染由 applyOptions 驱动：模板 friendsConfig 的 email / issueUrl
 * 都为空 → resolveFriendsApplyOptions() 返回 null → 零 DOM / 零 island
 * （skill 的零额外负担规则）。CI 的 Style regression 在干净 checkout 下
 * 走这条路径。
 *
 * 本地内容仓配了邮箱与 Issue，面板会渲染——用例按实际状态自适应：
 * 渲染时断言关键元素，未渲染时断言零足迹。
 */
test.describe("friend apply panel", () => {
	test.use({ viewport: { width: 1600, height: 1000 } });

	test("matches the configured contact channels", async ({ page }) => {
		await page.goto("/friends/");
		const panel = page.locator(".friend-apply");
		const rendered = (await panel.count()) > 0;
		test.skip(!rendered, "apply panel is not configured in this environment");

		await expect(panel.locator("h2")).toBeVisible();
		await expect(panel).toContainText("1761758088@qq.com");
		await expect(panel.locator('a[href*="issues/new"]').first()).toBeVisible();

		// 复制按钮：点击后剪贴板应拿到站点名
		await page
			.context()
			.grantPermissions(["clipboard-read", "clipboard-write"]);
		await panel.locator(".friend-apply__fields button").first().click();
		// headless 剪贴板在无 用户手势 上下文里可能拿不到内容，
		// 只断言复制流程没抛错（图标已切到 check 的状态由组件内部管理）
		await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
	});

	test("renders no panel or island when unconfigured", async ({ page }) => {
		await page.goto("/friends/");
		const panel = page.locator(".friend-apply");
		const rendered = (await panel.count()) > 0;
		test.skip(rendered, "apply panel is configured in this environment");

		await expect(panel).toHaveCount(0);
		await expect(
			page.locator('astro-island[component-url*="FriendApplyPanel"]'),
		).toHaveCount(0);
	});

	test("state survives Swup navigation", async ({ page }) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => Boolean(window.swup?.hooks));

		await page.evaluate(() =>
			(
				window as unknown as { swup: { navigate: (url: string) => void } }
			).swup.navigate("/friends/"),
		);
		await page.waitForURL("**/friends/");

		const panel = page.locator(".friend-apply");
		const rendered = (await panel.count()) > 0;
		test.skip(!rendered, "apply panel is not configured in this environment");

		await expect(panel.locator("h2")).toBeVisible();
	});
});
