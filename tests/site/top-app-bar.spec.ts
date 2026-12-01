import { expect, test } from "@playwright/test";
import { aboutConfig } from "../../src/config/aboutConfig";
import { albumsConfig } from "../../src/config/albumsConfig";
import { animeConfig } from "../../src/config/animeConfig";
import { compassConfig } from "../../src/config/compassConfig";
import { devicesConfig } from "../../src/config/devicesConfig";
import { friendsConfig } from "../../src/config/friendsConfig";
import { momentsConfig } from "../../src/config/momentsConfig";
import { projectsConfig } from "../../src/config/projectsConfig";
import { siteConfig } from "../../src/config/siteConfig";
import { skillsConfig } from "../../src/config/skillsConfig";
import { timelineConfig } from "../../src/config/timelineConfig";

/**
 * 功能开关 → 对应导航路由（与 `src/config/navBarConfig.ts` 的裁剪表同源）。
 * 关闭的功能页面会重定向 `/404/`，导航入口必须一并消失，因此这里按开关断言。
 */
const featureRoutes: Array<[string, boolean, string]> = [
	["friends", friendsConfig.enable, "/friends/"],
	["moments", momentsConfig.enable, "/moments/"],
	["anime", animeConfig.enable, "/anime/"],
	["compass", compassConfig.enable, "/compass/"],
	["albums", albumsConfig.enable, "/albums/"],
	["timeline", timelineConfig.enable, "/timeline/"],
	["projects", projectsConfig.enable, "/projects/"],
	["devices", devicesConfig.enable, "/devices/"],
	["skills", skillsConfig.enable, "/skills/"],
	["about", aboutConfig.enable, "/about/"],
];

test.describe("top app bar content alignment", () => {
	test("centers navigation while keeping the blog title on the left", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });

		const content = page.locator("#navbar > div").first();
		const title = content.locator(":scope > a");
		const nav = content.locator(":scope > nav");

		await expect(title).toHaveText(siteConfig.title);
		await expect(title).not.toHaveClass(/lg:absolute/);
		await expect(nav).toBeVisible();
		await expect(nav).toHaveClass(/lg:absolute/);

		const geometry = await Promise.all([
			content.boundingBox(),
			nav.boundingBox(),
		]);
		expect(geometry[0]).not.toBeNull();
		expect(geometry[1]).not.toBeNull();
		expect(geometry[1]!.x + geometry[1]!.width / 2).toBeCloseTo(
			geometry[0]!.x + geometry[0]!.width / 2,
			0,
		);
	});
});

test.describe("navigation feature gating", () => {
	test("lists exactly the enabled feature pages in the top bar", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });

		for (const [feature, enabled, href] of featureRoutes) {
			await expect(
				page.locator(`#navbar nav a[href="${href}"]`),
				`top bar entry for ${feature}`,
			).toHaveCount(enabled ? 1 : 0);
		}
	});

	test("keeps the mobile drawer free of dead feature links", async ({
		page,
	}) => {
		// 抽屉只在窄屏出现（`lg:!hidden`），分组子项展开后才进入 DOM。
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/", { waitUntil: "domcontentloaded" });
		// Astro 开发工具栏是客户端注入的覆盖层，会挡住抽屉按钮的点击；不属于主题 UI。
		await page.addStyleTag({
			content: "astro-dev-toolbar { display: none !important; }",
		});
		await page.locator("#nav-drawer-switch").click();

		const groupHeads = page.locator(".site-drawer__group-head");
		for (let index = 0; index < (await groupHeads.count()); index += 1) {
			await groupHeads.nth(index).click();
		}

		for (const [feature, enabled, href] of featureRoutes) {
			await expect(
				page.locator(`.site-drawer a[href="${href}"]`),
				`drawer entry for ${feature}`,
			).toHaveCount(enabled ? 1 : 0);
		}
	});
});

/**
 * 下拉菜单当前项：全部页面走 SSR 直出，DOM 里的子菜单项即使默认折叠
 * 也带有 `aria-current` / `--active`，因此不需要 hover 展开。
 */
const submenuActiveCases: Array<{
	path: string;
	key: string;
	parent?: string;
}> = [
	// 模板默认导航：Friends 是顶级直链（无胶囊，只有文字色变化）。
	// 内容仓把它挪进「曲奇」下拉后才是子项——此处按模板行为断言。
	{ path: "/friends/", key: "friends" },
	// guestbook / fcircle / rss / atom 不在模板默认导航里，
	// 内容仓配置后才会出现（它们的高亮在内容仓驱动的环境验证）。
];

test.describe("submenu active state", () => {
	test.use({ viewport: { width: 1280, height: 900 } });

	test("marks the top-level friends link as current on /friends/", async ({
		page,
	}) => {
		await page.goto("/friends/", { waitUntil: "domcontentloaded" });

		const link = page.locator('.top-app-bar__nav-link[data-nav-key="friends"]');
		await expect(link).toHaveCount(1);
		await expect(link).toHaveAttribute("aria-current", "page");
		await expect(link).toHaveClass(/top-app-bar__nav-link--active/);
		// 顶级直链不该有胶囊底（胶囊只给下拉子项）
		await expect(link).not.toHaveClass(/top-app-bar__submenu-item/);
	});

	test("keeps submenu active state in sync during Swup navigation", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => Boolean(window.swup?.hooks));

		// 模板默认下 /guestbook/ 无导航项，断言从首页切到 archive 的状态同步
		await page.evaluate(() =>
			(
				window as unknown as { swup: { navigate: (url: string) => void } }
			).swup.navigate("/archive/"),
		);
		await page.waitForURL("**/archive/");

		const archive = page.locator(
			'.top-app-bar__nav-link[data-nav-key="archive"]',
		);
		await expect(archive).toHaveAttribute("aria-current", "page");
		await expect(archive).toHaveClass(/top-app-bar__nav-link--active/);

		const home = page.locator('.top-app-bar__nav-link[data-nav-key="home"]');
		await expect(home).not.toHaveAttribute("aria-current", "page");
	});
});
