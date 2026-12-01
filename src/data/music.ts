import type { TrackDescriptor } from "@/types/musicConfig";

/**
 * 侧栏音乐本地曲目数据源（内容仓版本，会覆盖主题仓同名文件）。
 *
 * 添加曲目：在 musicTracks 中追加一项即可：
 * - id: 唯一标识
 * - title: 曲目标题
 * - artist: 艺术家（可选）
 * - cover: 封面图地址（可选）
 * - source: 音频文件地址（相对 /public 或绝对 URL）
 * - duration: 曲目时长（秒，可选）
 *
 * 列表为空时 local 模式整体关闭；mixed 模式只保留远程歌单。
 */
// biome-ignore format: shirones override-test 依赖数组结束符独占一行
export const musicTracks: readonly TrackDescriptor[] = [
];
