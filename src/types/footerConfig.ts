/**
 * 页脚自定义 HTML 注入配置类型。
 */
export interface FooterConfig {
	/**
	 * 是否启用自定义页脚 HTML 注入。
	 * 开启后将读取 src/config/FooterConfig.html 中的内容注入到页脚；
	 * 关闭时（false）满足零额外负担，不进行文件读取与额外 DOM 渲染。
	 */
	enable: boolean;
	/**
	 * 作者署名。设置后页脚的版本行替换为「{label} {text}」的链接；
	 * 省略时保持默认的版本号显示，主题本身不写死任何个人身份。
	 */
	signature?: FooterSignature | null;
}

/** 页脚署名：一行「前缀 + 可点击的名字」 */
export interface FooterSignature {
	/** 署名前缀，例如 "Customized & Maintained with ❤️ by" */
	label: string;
	/** 署名链接文字，例如 "Cookieidea" */
	text: string;
	/** 署名链接地址 */
	url: string;
}
