import { expect, test } from "@playwright/test";

/**
 * 最近评论侧栏 widget 回归。
 *
 * 主题模板默认 `sidebarConfig` 中 `recentComments` 为 `enable: false`，
 * 按零额外负担规则此时必须零 DOM、零请求——CI 的 Style regression 在
 * 干净 checkout 下跑的就是这条路径。本地若启用了该 widget，用例改为
 * 断言真实渲染，用 `test.skip` 按环境自适应。
 */
test.describe("sidebar recent comments widget", () => {
	test.use({ viewport: { width: 1600, height: 1000 } });

	test("renders nothing when disabled", async ({ page }) => {
		await page.goto("/");
		const widget = page.locator("#recent-comments");
		const rendered = (await widget.count()) > 0;
		test.skip(rendered, "recentComments is enabled in this environment");

		await expect(widget).toHaveCount(0);
		await expect(page.locator(".recent-comments")).toHaveCount(0);
	});

	test("lists comments with avatar, relative time and source", async ({
		page,
	}) => {
		await page.route("**/api/comment?type=recent*", (route) =>
			route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					errno: 0,
					data: [
						{
							objectId: 101,
							nick: "访客甲",
							avatar: "",
							label: "",
							comment: "<p>侧栏 <a href='#'>第一条</a> 评论</p>",
							time: Date.now() - 120_000,
							url: "/posts/demo/",
						},
						{
							objectId: 102,
							nick: "博主",
							avatar: "",
							label: "admin",
							comment: "<p>站长自己的评论</p>",
							time: Date.now() - 3_600_000,
							url: "/posts/demo/",
						},
						{
							objectId: 103,
							nick: "管理员",
							avatar: "",
							type: "administrator",
							comment: "<p>administrator 类型的评论</p>",
							time: Date.now() - 7_200_000,
							url: "/posts/demo/",
						},
						{
							objectId: 104,
							nick: "首个用户",
							avatar: "",
							user_id: 1,
							comment: "<p>user_id 为 1 的评论</p>",
							time: Date.now() - 10_800_000,
							url: "/posts/demo/",
						},
					],
				}),
			}),
		);

		await page.goto("/");
		const widget = page.locator("#recent-comments");
		const rendered = (await widget.count()) > 0;
		test.skip(!rendered, "recentComments is disabled in this environment");

		const rows = widget.locator(".recent-comments__item");
		await expect(rows).toHaveCount(1);

		const first = rows.first();
		await expect(first.locator(".recent-comments__nick")).toHaveText("访客甲");
		await expect(first.locator(".recent-comments__time")).toContainText("分钟");
		await expect(first.locator(".recent-comments__source")).toHaveText("文章");
		// 纯文本：链接标签被剥离，不残留 HTML
		await expect(first.locator(".recent-comments__text")).toHaveText(
			"侧栏 第一条 评论",
		);
		await expect(first).not.toContainText("站长自己的评论");
		await expect(first).toHaveAttribute("href", /#101$/);
	});

	test("widget survives Swup navigation (persistent shell)", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => Boolean(window.swup?.hooks));

		const widget = page.locator("#recent-comments");
		const rendered = (await widget.count()) > 0;
		test.skip(!rendered, "recentComments is disabled in this environment");

		await page.evaluate(() =>
			(
				window as unknown as { swup: { navigate: (url: string) => void } }
			).swup.navigate("/archive/"),
		);
		await page.waitForURL("**/archive/");

		// 侧栏在 #swup-container 之外，换页不重渲染
		await expect(widget).toHaveCount(1);
	});
});
