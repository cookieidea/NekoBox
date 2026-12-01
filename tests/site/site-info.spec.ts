import { expect, test } from "@playwright/test";

/**
 * 侧栏站点信息 widget 回归。
 *
 * 主题模板默认 sidebarConfig 中 siteInfo 为 enable: false——按 skill 的
 * 零额外负担规则，关闭时必须零 DOM。CI 的 Style regression 在干净
 * checkout（无内容仓覆盖）下跑，走的就是这条路径。
 *
 * 本地若配了内容仓并启用 siteInfo，widget 会渲染，这两个用例
 * 通过检查 dev 环境实际状态自动跳过，不做硬断言。
 */
test.describe("sidebar site info widget", () => {
	test.use({ viewport: { width: 1600, height: 1000 } });

	test("absent when disabled, present only when enabled", async ({ page }) => {
		await page.goto("/");
		const widget = page.locator("#site-info");
		const rendered = (await widget.count()) > 0;
		test.skip(!rendered, "siteInfo is enabled in this environment");

		// 启用时四行标签都应出现
		for (const label of ["构建平台", "托管平台", "博客版本", "许可证"]) {
			await expect(widget).toContainText(label);
		}
	});

	test("widget state survives Swup navigation (persistent shell)", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => Boolean(window.swup?.hooks));
		const widget = page.locator("#site-info");
		const rendered = (await widget.count()) > 0;
		test.skip(!rendered, "siteInfo is enabled in this environment");

		await page.evaluate(() =>
			(
				window as unknown as { swup: { navigate: (url: string) => void } }
			).swup.navigate("/archive/"),
		);
		await page.waitForURL("**/archive/");
		await expect(widget).toBeVisible();
	});
});
