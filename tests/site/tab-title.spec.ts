import { expect, test } from "@playwright/test";
import { siteConfig } from "../../src/config/siteConfig";

/**
 * Layout.astro 的 tabTitleAlert 内联脚本：
 * - 标签页隐藏时标题换成 away；
 * - 切回来先显示 back，停留 backDurationMs 后恢复原标题；
 * - 从 bfcache 恢复（pageshow persisted=true）时兜底恢复卡住的提醒标题。
 *
 * headless Chrome 下 document.hidden 是只读属性，但原型上的 descriptor 可配置，
 * 因此用 Object.defineProperty 覆盖 getter 后派发 visibilitychange 即可模拟切换。
 */
const tabTitleAlert = siteConfig.tabTitleAlert;
const AWAY = tabTitleAlert?.away ?? "";
const BACK = tabTitleAlert?.back ?? "";
const HOLD = tabTitleAlert?.backDurationMs ?? 1200;

test.describe("标签页标题提醒", () => {
	test.beforeEach(async ({ page }) => {
		test.skip(
			!tabTitleAlert,
			"siteConfig.tabTitleAlert 未配置，Layout 不输出脚本",
		);
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await expect(page).not.toHaveTitle(AWAY);
	});

	test("切走标签页时标题变为 away", async ({ page }) => {
		await page.evaluate(() => {
			Object.defineProperty(document, "hidden", {
				configurable: true,
				get: () => true,
			});
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "hidden",
			});
			document.dispatchEvent(new Event("visibilitychange"));
		});

		await expect(page).toHaveTitle(AWAY);
	});

	test("切回时先显示 back，停留后恢复原标题", async ({ page }) => {
		const originalTitle = await page.title();

		await page.evaluate(() => {
			Object.defineProperty(document, "hidden", {
				configurable: true,
				get: () => true,
			});
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "hidden",
			});
			document.dispatchEvent(new Event("visibilitychange"));
		});
		await expect(page).toHaveTitle(AWAY);

		await page.evaluate(() => {
			Object.defineProperty(document, "hidden", {
				configurable: true,
				get: () => false,
			});
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "visible",
			});
			document.dispatchEvent(new Event("visibilitychange"));
		});

		// 切回后立即显示 back，而不是直接恢复原标题。
		await expect(page).toHaveTitle(BACK);
		await page.waitForTimeout(HOLD + 250);
		await expect(page).toHaveTitle(originalTitle);
	});

	test("bfcache pageshow 兜底恢复卡在 back 的标题", async ({ page }) => {
		const originalTitle = await page.title();

		// 模拟 bfcache 恢复前页面标题恰好停在 back 的状态。
		await page.evaluate((back) => {
			document.title = back;
		}, BACK);
		await expect(page).toHaveTitle(BACK);

		await page.evaluate(() => {
			window.dispatchEvent(
				new PageTransitionEvent("pageshow", { persisted: true }),
			);
		});

		// bfcache 路径应当同步恢复，不能等 backDurationMs 的定时器。
		await expect(page).toHaveTitle(originalTitle, { timeout: 1_000 });
	});
});
