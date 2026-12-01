<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import ProgressIndicator from "@components/atoms/feedback/ProgressIndicator.svelte";
import Tooltip from "@components/atoms/overlay/Tooltip.svelte";
import Icon from "@iconify/svelte";
import { collapse } from "@utils/motion";
import { onMount } from "svelte";
import type { ResolvedMusicOptions } from "@/config/musicConfig";
import type {
	MusicErrorCode,
	MusicRuntime,
	MusicSnapshot,
	PlaybackMode,
} from "@/types/musicConfig";

interface Labels {
	previous: string;
	play: string;
	pause: string;
	next: string;
	mute: string;
	unmute: string;
	playbackMode: string;
	modeSequence: string;
	modeRepeatOne: string;
	modeShuffle: string;
	progress: string;
	volume: string;
	showPlaylist: string;
	hidePlaylist: string;
	lyrics: string;
	noLyrics: string;
	empty: string;
	loading: string;
	notRequested: string;
	nowPlaying: string;
	errors: Record<MusicErrorCode, string>;
}

interface Props {
	options: ResolvedMusicOptions;
	labels: Labels;
}

let { options, labels }: Props = $props();
let runtime = $state<MusicRuntime | null>(null);
const hasInitialTracks = options.playlist.length > 0;
const hasMeting =
	(options.provider === "meting" || options.provider === "mixed") &&
	Boolean(options.meting?.id);

let snapshot = $state<MusicSnapshot>({
	playlist: options.playlist,
	currentIndex: hasInitialTracks ? 0 : -1,
	currentTrack: options.playlist[0] ?? null,
	status: "idle",
	currentTime: 0,
	duration: options.playlist[0]?.duration ?? 0,
	volume: options.defaultVolume,
	muted: false,
	mode: options.defaultMode,
	error: hasInitialTracks || hasMeting ? null : "empty-playlist",
});
let playlistOpen = $state(false);
let playerEl = $state<HTMLElement | null>(null);
const playlistId = "sidebar-music-playlist";

const modeLabels: Record<PlaybackMode, string> = {
	sequence: labels.modeSequence,
	"repeat-one": labels.modeRepeatOne,
	shuffle: labels.modeShuffle,
};
const modeIcons: Record<PlaybackMode, string> = {
	sequence: "material-symbols:repeat-rounded",
	"repeat-one": "material-symbols:repeat-one-rounded",
	shuffle: "material-symbols:shuffle-rounded",
};

/**
 * 解析 LRC 文本：[mm:ss.xx]歌词，一行可带多个时间戳（副歌重复）。
 * 返回按时间升序的数组；空行与纯元信息行（[ar:]、[ti:] 等）忽略。
 */
function parseLrc(text: string): { time: number; text: string }[] {
	const out: { time: number; text: string }[] = [];
	for (const rawLine of text.split(/\r?\n/)) {
		const match = rawLine.match(
			/^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/,
		);
		if (!match) continue;
		const content = match[2].trim();
		if (!content) continue;
		const stamps = match[1].match(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g) ?? [];
		for (const stamp of stamps) {
			const parts = stamp.match(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/);
			if (!parts) continue;
			const minutes = Number(parts[1]);
			const seconds = Number(parts[2]);
			const fraction = parts[3] ? Number(`0.${parts[3]}`) : 0;
			out.push({ time: minutes * 60 + seconds + fraction, text: content });
		}
	}
	return out.sort((a, b) => a.time - b.time);
}

let lyricsOpen = $state(false);
let lyricsListEl = $state<HTMLElement | null>(null);

/**
 * 歌词文本。本地曲目的 lrc 就是 LRC 正文；Meting 等云端源给的是**一个 URL**
 * （形如 ...&type=lrc&id=xxx），必须再请求一次才能拿到正文。
 */
let lyricText = $state("");

// snapshot 每次进度变化都会换引用，effect 会反复重跑；用两个集合保证同一个
// 歌词 URL 只请求一次（已完成的放 cache，进行中的放 pending）。
const lyricCache = new Map<string, string>();
const lyricPending = new Set<string>();

$effect(() => {
	const raw = snapshot.currentTrack?.lrc ?? "";
	if (!raw) {
		lyricText = "";
		return;
	}
	if (!/^https?:\/\//i.test(raw)) {
		lyricText = raw;
		return;
	}
	const cached = lyricCache.get(raw);
	if (cached !== undefined) {
		lyricText = cached;
		return;
	}
	if (lyricPending.has(raw)) return;
	lyricPending.add(raw);
	fetch(raw)
		.then((response) => (response.ok ? response.text() : ""))
		.then((text) => {
			lyricCache.set(raw, text);
			lyricPending.delete(raw);
			// 只有当前曲目仍是这个 URL 时才写入
			if ((snapshot.currentTrack?.lrc ?? "") === raw) lyricText = text;
		})
		.catch(() => {
			lyricCache.set(raw, "");
			lyricPending.delete(raw);
		});
});

const lyricLines = $derived(parseLrc(lyricText));
const currentLyricIndex = $derived.by(() => {
	const t = currentEffectiveTime;
	let index = -1;
	for (let i = 0; i < lyricLines.length; i += 1) {
		if (lyricLines[i].time <= t) index = i;
		else break;
	}
	return index;
});
const currentLyricText = $derived(
	currentLyricIndex >= 0 ? (lyricLines[currentLyricIndex]?.text ?? "") : "",
);

// 展开时让当前行保持在可视区中部。
// 注意：不能用 scrollIntoView——它会连带滚动整个页面，导致展开歌词时页面跳。
// 这里只改歌词容器自身的 scrollTop。
//
// 用 rect 差值而不是 offsetTop：歌词列表自身没有 position，
// offsetTop 会以最近的定位祖先（整个播放器）为基准，导致每一行都偏下。
// rect 差值只关心两个元素的实际位置，与定位上下文无关。
$effect(() => {
	if (!lyricsOpen) return;
	const index = currentLyricIndex;
	void index;
	const list = lyricsListEl;
	if (!list) return;
	const active = list.querySelector<HTMLElement>("[data-active='true']");
	if (!active) return;

	const listRect = list.getBoundingClientRect();
	const activeRect = active.getBoundingClientRect();
	// active 相对列表内容顶部的距离 = 当前 scrollTop + 两者视口偏移差
	const offsetWithinContent = list.scrollTop + (activeRect.top - listRect.top);
	const targetTop =
		offsetWithinContent - (listRect.height - activeRect.height) / 2;

	list.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
});

const playing = $derived(snapshot.status === "playing");
const loading = $derived(snapshot.status === "loading");
const hasTracks = $derived(snapshot.playlist.length > 0);
// meting 源配置了但尚未发起过请求：此时既不是「正在加载」也不是「歌单为空」，
// 显示「尚未请求」占位，不能把「尚未请求」谎报成「正在加载」（见 issue #58）。
const notYetRequested = $derived(
	hasMeting &&
		!hasTracks &&
		snapshot.status === "idle" &&
		snapshot.error === null,
);
const currentTitle = $derived(
	snapshot.currentTrack?.title ??
		(loading
			? labels.loading
			: notYetRequested
				? labels.notRequested
				: labels.empty),
);
const currentArtist = $derived(
	snapshot.currentTrack?.artist ?? (loading ? "..." : "—"),
);

const modeLabel = $derived(modeLabels[snapshot.mode]);
const modeIcon = $derived(modeIcons[snapshot.mode]);
const duration = $derived(Math.max(0, snapshot.duration));
let draggingSeek = $state(false);
let dragTime = $state<number | null>(null);

const currentEffectiveTime = $derived(
	draggingSeek && dragTime !== null ? dragTime : snapshot.currentTime,
);
const progressMax = $derived(duration > 0 ? duration : 1);
const progressRatio = $derived(
	duration > 0 ? Math.min(Math.max(currentEffectiveTime / duration, 0), 1) : 0,
);
const displayTime = $derived(formatTime(currentEffectiveTime));
const displayDuration = $derived(formatTime(duration));
const progressLabel = $derived(
	labels.progress
		.replace("{current}", displayTime)
		.replace("{duration}", displayDuration),
);
const volumeLabel = $derived(
	labels.volume.replace("{volume}", String(Math.round(snapshot.volume * 100))),
);
const liveMessage = $derived.by(() => {
	if (snapshot.error && snapshot.status === "error")
		return labels.errors[snapshot.error];
	if (snapshot.status === "loading") return labels.loading;
	if (snapshot.currentTrack && snapshot.status === "playing") {
		return labels.nowPlaying.replace("{title}", snapshot.currentTrack.title);
	}
	return "";
});

onMount(() => {
	// 歌词开关由卡片标题栏右侧的图标按钮控制（slot="title-icon"，在 Astro 层渲染）
	const lyricToggle = document.getElementById("music-lyrics-toggle");
	const syncLyricToggle = () => {
		lyricToggle?.setAttribute("aria-expanded", String(lyricsOpen));
		lyricToggle?.classList.toggle("music-lyrics-toggle--active", lyricsOpen);
	};
	const onLyricToggle = () => {
		lyricsOpen = !lyricsOpen;
		// 与播放列表互斥
		if (lyricsOpen) playlistOpen = false;
		syncLyricToggle();
	};
	lyricToggle?.addEventListener("click", onLyricToggle);
	syncLyricToggle();

	let unsubscribe = () => {};
	let active = true;
	let viewportObserver: IntersectionObserver | null = null;
	void import("@utils/music").then(({ getMusicRuntime }) => {
		if (!active) return;
		runtime = getMusicRuntime(options);
		unsubscribe = runtime.subscribe((next) => {
			snapshot = next;
		});
		// 挂载即初始化：有本地曲目、或显式配置了 preload: "metadata" 时才主动拉取。
		// 纯远程（mixed/meting）且本地为空时保持按需——否则组件一进页面就打出
		// 一次第三方请求，违背零额外负担；用户点播放或展开歌单时才初始化。
		if (hasInitialTracks || options.meting?.preload === "metadata") {
			void runtime.initialize();
		}
		// preload: "metadata" —— 组件进入视口时预取歌单元数据（仅元信息，不预取音频）。
		// 未配置/配置 "none" 时保持按需：等用户播放或展开播放列表才请求。
		if (
			hasMeting &&
			!hasInitialTracks &&
			options.meting?.preload === "metadata" &&
			playerEl &&
			typeof IntersectionObserver !== "undefined"
		) {
			viewportObserver = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (entry.isIntersecting) {
							viewportObserver?.disconnect();
							viewportObserver = null;
							void runtime?.initialize();
						}
					}
				},
				{ rootMargin: "0px", threshold: 0 },
			);
			viewportObserver.observe(playerEl);
		}
	});
	return () => {
		active = false;
		viewportObserver?.disconnect();
		viewportObserver = null;
		unsubscribe();
	};
});

function formatTime(value: number): string {
	if (!Number.isFinite(value) || value < 0) return "0:00";
	const seconds = Math.floor(value);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function cycleMode(): void {
	const modes: PlaybackMode[] = ["sequence", "repeat-one", "shuffle"];
	const index = modes.indexOf(snapshot.mode);
	runtime?.setMode(modes[(index + 1) % modes.length]);
}

function togglePlaylist(): void {
	playlistOpen = !playlistOpen;
	// 与歌词抽屉互斥：同一时间只展开一个（与 lengxiqwq 的行为一致）
	if (playlistOpen) lyricsOpen = false;
	if (playlistOpen) void runtime?.initialize();
}

function onProgressPointerDown(): void {
	draggingSeek = true;
}

function onProgressInput(event: Event): void {
	const val = Number((event.currentTarget as HTMLInputElement).value);
	dragTime = Number.isFinite(val) ? Math.max(0, val) : null;
}

function onProgressChange(event: Event): void {
	const val = Number((event.currentTarget as HTMLInputElement).value);
	draggingSeek = false;
	dragTime = null;
	if (Number.isFinite(val)) {
		runtime?.seek(Math.max(0, val));
	}
}

function onProgressPointerUp(event: PointerEvent): void {
	draggingSeek = false;
	const input = event.currentTarget as HTMLInputElement;
	const val = Number(input.value);
	dragTime = null;
	if (Number.isFinite(val)) {
		runtime?.seek(Math.max(0, val));
	}
}

function setVolume(event: Event): void {
	runtime?.setVolume(Number((event.currentTarget as HTMLInputElement).value));
}
</script>

	<div class="music-player" data-music-player bind:this={playerEl}>
		<div class="music-player__track">
			<div class={`music-player__cover${playing ? " music-player__cover--playing" : ""}`}>
				{#if snapshot.currentTrack?.cover}
					<img
						src={snapshot.currentTrack.cover}
						srcset={snapshot.currentTrack.coverSrcset}
						sizes={snapshot.currentTrack.coverSizes}
						width={snapshot.currentTrack.coverWidth}
						height={snapshot.currentTrack.coverHeight}
						alt=""
						loading="lazy"
						decoding="async"
					/>
				{:else}
					<Icon icon="material-symbols:music-note-rounded" aria-hidden="true" />
				{/if}
			</div>
			<div class="music-player__metadata">
				<strong title={currentTitle}>{currentTitle}</strong>
				<span title={currentArtist}>{currentArtist}</span>
				<div class="music-player__submeta">
					<div class="music-player__time-display" aria-hidden="true">
						<span>{displayTime}</span>
						<span class="music-player__time-separator">/</span>
						<span>{displayDuration}</span>
					</div>
					<div class="music-player__volume-inline">
						<Tooltip label={snapshot.muted ? labels.unmute : labels.mute} placement="top">
							<IconButton
								icon="material-symbols:volume-up-rounded"
								checkedIcon="material-symbols:volume-off-rounded"
								label={snapshot.muted ? labels.unmute : labels.mute}
								size="xsmall"
								toggle
								checked={snapshot.muted}
								onclick={() => runtime?.setMuted(!snapshot.muted)}
							/>
						</Tooltip>
						<div class="music-player__volume-slider-wrap">
							<input
								type="range"
								min="0"
								max="1"
								step="0.01"
								value={snapshot.volume}
								aria-label={volumeLabel}
								oninput={setVolume}
								class="music-player__volume-slider"
								style={`--vol-pct: ${Math.round(snapshot.volume * 100)}%`}
							/>
						</div>
					</div>
				</div>
			</div>
		</div>


		<div class="music-player__progress">
			<div class="music-player__progress-control">
				<ProgressIndicator
					variant="linear"
					wavy
					progress={progressRatio}
					amplitude={playing ? 1 : 0}
					label={progressLabel}
					ariaHidden
					showStop={false}
					showThumb
					class="music-player__progress-visual"
				/>
				<input
					type="range"
					min="0"
					max={progressMax}
					step="0.1"
					value={Math.min(currentEffectiveTime, progressMax)}
					disabled={duration <= 0 || !hasTracks}
					aria-label={progressLabel}
					onpointerdown={onProgressPointerDown}
					onpointerup={onProgressPointerUp}
					oninput={onProgressInput}
					onchange={onProgressChange}
				/>
			</div>
		</div>

		<div class="music-player__controls">
			<Tooltip label={modeLabel} placement="top">
				<IconButton
					icon={modeIcon}
					label={`${labels.playbackMode}: ${modeLabel}`}
					size="xsmall"
					disabled={!hasTracks}
					onclick={cycleMode}
				/>
			</Tooltip>
			<Tooltip label={labels.previous} placement="top">
				<IconButton
					icon="material-symbols:skip-previous-rounded"
					label={labels.previous}
					size="small"
					disabled={!hasTracks}
					onclick={() => void runtime?.previous()}
				/>
			</Tooltip>
			<Tooltip label={playing ? labels.pause : labels.play} placement="top">
				<IconButton
					icon="material-symbols:play-arrow-rounded"
					checkedIcon="material-symbols:pause-rounded"
					label={playing ? labels.pause : labels.play}
					variant="filled"
					size="medium"
					toggle
					checked={playing}
					disabled={!hasTracks && !hasMeting}
					onclick={() => void runtime?.toggle()}
				/>
			</Tooltip>
			<Tooltip label={labels.next} placement="top">
				<IconButton
					icon="material-symbols:skip-next-rounded"
					label={labels.next}
					size="small"
					disabled={!hasTracks}
					onclick={() => void runtime?.next()}
				/>
			</Tooltip>
			<Tooltip label={playlistOpen ? labels.hidePlaylist : labels.showPlaylist} placement="top">
				<IconButton
					icon="material-symbols:queue-music-rounded"
					label={playlistOpen ? labels.hidePlaylist : labels.showPlaylist}
					size="xsmall"
					class="music-player__playlist-toggle"
					ariaExpanded={playlistOpen}
					ariaControls={playlistId}
					disabled={!hasTracks && !hasMeting}
					onclick={togglePlaylist}
				/>
			</Tooltip>
		</div>

		{#if lyricLines.length > 0}
			<div
				class="music-player__lyrics-panel"
				inert={!lyricsOpen}
				aria-hidden={!lyricsOpen}
				use:collapse={{ open: lyricsOpen }}
			>
				<div class="music-player__lyrics-list" bind:this={lyricsListEl}>
					{#each lyricLines as line, index (index)}
						<button
							type="button"
							class="music-player__lyrics-item"
							class:music-player__lyrics-item--active={index === currentLyricIndex}
							data-active={index === currentLyricIndex}
							onclick={() => runtime?.seek(line.time)}
						>
							{line.text}
						</button>
					{/each}
				</div>
			</div>
		{/if}

		<div
			id={playlistId}
			class="music-player__playlist-panel"
			inert={!playlistOpen}
			aria-hidden={!playlistOpen}
			use:collapse={{ open: playlistOpen }}
		>
		{#if hasTracks}
			<ol class="music-player__playlist">
				{#each snapshot.playlist as track, index (track.id)}
					<li>
						<button
							type="button"
							class={`music-player__playlist-item m3-state-layer${index === snapshot.currentIndex ? " music-player__playlist-item--current" : ""}`}
							aria-current={index === snapshot.currentIndex ? "true" : undefined}
							onclick={() => void runtime?.select(index)}
						>
							<span class="music-player__playlist-index" aria-hidden="true">
								{#if index === snapshot.currentIndex && playing}
									<Icon icon="material-symbols:play-arrow-rounded" />
								{:else}
									{index + 1}
								{/if}
							</span>
							<span class="music-player__playlist-copy">
								<strong>{track.title}</strong>
								{#if track.artist}<span>{track.artist}</span>{/if}
							</span>
							{#if track.duration}
								<time>{formatTime(track.duration)}</time>
							{/if}
						</button>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="music-player__empty">{labels.empty}</p>
		{/if}
	</div>

	{#if snapshot.error && snapshot.status === "error"}
		<p class="music-player__error">{labels.errors[snapshot.error]}</p>
	{/if}
	<p class="sr-only" aria-live="polite" aria-atomic="true">{liveMessage}</p>
</div>
