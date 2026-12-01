import { expect, test } from "@playwright/test";

/**
 * 侧栏站点信息 widget 回归：
 * - SSR 直出四行常驻信息（构建平台 / 托管平台 / 博客版本 / 许可证）；
 * - 折叠区默认收起，点击展开后可见，再点收起；
 * - Swup 站内导航后侧栏仍在（持久壳外，不随容器替换）。
 */
test.describe("sidebar site info widget", () => {
	// 侧栏在 xl 断点才出现在主栏旁，这里用宽视口
	test.use({ viewport: { width: 1600, height: 1000 } });

	test("renders the four always-visible rows on first paint", async ({
		page,
	}) => {
		await page.goto("/");
		const widget = page.locator("#site-info");
		await expect(widget).toBeVisible();

		const rows = widget.locator(".site-info__row, [class*='justify-between']");
		await expect(rows.first()).toBeVisible();

		// 四个标签用 i18n 文案，中文站点下应直接可读
		for (const label of ["构建平台", "托管平台", "博客版本", "许可证"]) {
			await expect(widget).toContainText(label);
		}
	});

	test("detail grid starts collapsed and toggles", async ({ page }) => {
		await page.goto("/");
		const widget = page.locator("#site-info");
		const detail = widget.locator(".site-info-detail");
		const toggle = widget.locator(".site-info-toggle-btn");

		await expect(detail).toHaveClass(/collapsed/);
		await expect(toggle).toContainText("展开");

		await toggle.click();
		await expect(detail).not.toHaveClass(/collapsed/);
		await expect(toggle).toContainText("收起");
		await expect(widget).toContainText("站点域名");
		await expect(widget).toContainText("Astro");

		await toggle.click();
		await expect(detail).toHaveClass(/collapsed/);
	});

	test("survives Swup navigation because the sidebar lives outside the container", async ({
		page,
	}) => {
		await page.goto("/");
		await expect(page.locator("#site-info")).toBeVisible();

		// /archive/ 在「文章」下拉里，默认不可见，直接走 Swup 的导航 API
		await page.evaluate(async () => {
			const swup = (window as unknown as {
				swup?: { navigate: (url: string) => Promise<void> };
			}).swup;
			await swup?.navigate("/archive/");
		});
		await page.waitForURL("**/archive/");

		await expect(page.locator("#site-info")).toBeVisible();
		await expect(page.locator("#site-info")).toContainText("构建平台");
	});
});
