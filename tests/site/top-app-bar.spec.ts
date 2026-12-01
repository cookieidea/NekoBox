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
	parent: string;
}> = [
	{ path: "/friends/", key: "friends", parent: "曲奇" },
	{ path: "/guestbook/", key: "guestbook", parent: "曲奇" },
	{ path: "/fcircle/", key: "fcircle", parent: "曲奇" },
	{ path: "/rss/", key: "rss", parent: "更多" },
	{ path: "/atom/", key: "atom", parent: "更多" },
];

test.describe("submenu active state", () => {
	test.use({ viewport: { width: 1280, height: 900 } });

	for (const { path, key, parent } of submenuActiveCases) {
		test(`marks ${key} as current in the ${parent} submenu on ${path}`, async ({
			page,
		}) => {
			await page.goto(path, { waitUntil: "domcontentloaded" });

			const item = page.locator(
				`.top-app-bar__submenu-item[data-nav-key="${key}"]`,
			);
			await expect(item).toHaveCount(1);
			await expect(item).toHaveAttribute("aria-current", "page");
			await expect(item).toHaveClass(/top-app-bar__nav-link--active/);

			// 当前项必须位于约定的父级下拉菜单内，且是该菜单唯一高亮项。
			const group = page
				.locator(".top-app-bar__nav-group")
				.filter({ has: item });
			await expect(
				group.locator(":scope > button.top-app-bar__nav-link"),
			).toContainText(parent);
			await expect(
				page.locator('.top-app-bar__submenu-item[aria-current="page"]'),
			).toHaveCount(1);
		});
	}

	test("keeps submenu active state in sync during Swup navigation", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => Boolean(window.swup?.hooks));

		const guestbook = page.locator(
			'.top-app-bar__submenu-item[data-nav-key="guestbook"]',
		);
		await expect(guestbook).not.toHaveAttribute("aria-current", "page");
		await expect(
			page.locator('.top-app-bar__nav-link[data-nav-key="home"]'),
		).toHaveClass(/top-app-bar__nav-link--active/);

		await page.evaluate(() =>
			(
				window as unknown as { swup: { navigate: (url: string) => void } }
			).swup.navigate("/guestbook/"),
		);
		await page.waitForFunction(
			() =>
				document.getElementById("swup-container")?.dataset.currentPage ===
				"guestbook",
		);

		// 顶栏在 Swup 容器外，active 状态必须由内容替换事件同步过来。
		await expect(guestbook).toHaveAttribute("aria-current", "page");
		await expect(guestbook).toHaveClass(/top-app-bar__nav-link--active/);
		await expect(
			page.locator('.top-app-bar__nav-link[data-nav-key="home"]'),
		).not.toHaveClass(/top-app-bar__nav-link--active/);
		const cookieGroup = page
			.locator(".top-app-bar__nav-group")
			.filter({ has: guestbook });
		await expect(
			cookieGroup.locator(":scope > button.top-app-bar__nav-link"),
		).toHaveClass(/top-app-bar__nav-link--active/);
	});
});
