/**
 * 侧栏音乐播放器本地曲目数据源
 * 用于 music.yaml 中的 local 与 mixed 模式
 */

export interface TrackDescriptor {
	id: string;
	title: string;
	artist?: string;
	cover?: string;
	source: string;
	duration?: number;
	/** LRC 歌词文本；有则播放器可显示滚动歌词 */
	lrc?: string;
}

export const musicTracks: readonly TrackDescriptor[] = [];
