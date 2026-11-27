"use client";

import React, { useRef, useEffect, useState } from "react";
import { getFrameUrl, mapProgressToVideoFrame, TOTAL_FRAMES } from "../data/scenes";
import SceneOverlay from "./SceneOverlay";
import ScrollIndicator from "./ScrollIndicator";
import { createFrameStore, getDecodeWindowSize } from "../../lib/frameStore";
import { drawCover, fitCanvas } from "../../lib/canvas";

// Time constant of the easing toward the scroll position, in seconds.
const SMOOTHING_SECONDS = 0.15;
// The auto tour covers the whole runway in this long.
const TOUR_SECONDS = 30;

// The three clips, in playback order. `getFrameUrl` numbers them 1 to TOTAL_FRAMES.
const CLIPS = ["entering", "aisles", "checkout"].map((folder) => ({
  folder,
  frameCount: TOTAL_FRAMES / 3,
}));

const getClipFrameUrl = (folder: string, frameNumber: number) =>
  getFrameUrl(
    CLIPS.findIndex((clip) => clip.folder === folder) * (TOTAL_FRAMES / 3) + frameNumber
  );

interface ScrollVideoHeroProps {
  onProgressChange?: (progress: number) => void;
}

export default function ScrollVideoHero({ onProgressChange }: ScrollVideoHeroProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // User-facing progress state
  const [progress, setProgress] = useState<number>(0);
  const [isPlayingAuto, setIsPlayingAuto] = useState<boolean>(false);

  // Frame loading, canvas drawing and scroll playback
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Zero-based frame for a scroll position.
    const toFrame = (value: number) => mapProgressToVideoFrame(value) - 1;

    let targetFrame = 0;
    let drawnBitmap: ImageBitmap | null = null;
    let drawRequest = 0;

    const store = createFrameStore({
      scenes: CLIPS,
      getUrl: getClipFrameUrl,
      windowSize: getDecodeWindowSize(),
      // Decodes finish in bursts, so draw at most once per screen refresh.
      onDecoded: () => {
        if (drawRequest) return;
        drawRequest = requestAnimationFrame(() => {
          drawRequest = 0;
          draw();
        });
      },
      onProgress: () => {},
    });

    // Draws the best available frame, skipping repeat draws.
    function draw() {
      if (!ctx) return;
      const nearest = store.getNearest(targetFrame);
      if (!nearest || nearest.bitmap === drawnBitmap) return;
      drawCover(ctx, nearest.bitmap);
      drawnBitmap = nearest.bitmap;
    }

    const readScroll = () => {
      const container = containerRef.current;
      if (!container) return 0;
      const rect = container.getBoundingClientRect();
      const scrollable = rect.height - window.innerHeight;
      return scrollable > 0 ? Math.max(0, Math.min(1, -rect.top / scrollable)) : 0;
    };

    let target = readScroll();
    let current = target;
    let published = -1;
    let loop = 0;
    let lastTime = 0;

    const render = (settled: boolean) => {
      const frame = toFrame(current);
      if (frame !== targetFrame) {
        targetFrame = frame;
        store.setPlayhead(frame);
      }
      draw();
      // Re-render the overlays only for a visible change, or to land exactly.
      if (settled || Math.abs(current - published) > 0.0008) {
        published = current;
        setProgress(current);
        onProgressChange?.(current);
      }
    };

    // Ease toward the scroll position at the same speed on any refresh rate.
    // The loop stops once it has caught up.
    const tick = (time: number) => {
      const elapsed = Math.min(0.1, lastTime ? (time - lastTime) / 1000 : 1 / 60);
      lastTime = time;
      const ease = reduceMotion ? 1 : 1 - Math.exp(-elapsed / SMOOTHING_SECONDS);
      current += (target - current) * ease;
      const settled = Math.abs(target - current) < 0.0002;
      if (settled) current = target;
      render(settled);
      loop = settled ? 0 : requestAnimationFrame(tick);
      if (settled) lastTime = 0;
    };

    const onScroll = () => {
      target = readScroll();
      if (!loop) loop = requestAnimationFrame(tick);
    };

    const resizeObserver = new ResizeObserver(() => {
      if (fitCanvas(canvas)) {
        drawnBitmap = null; // resizing clears the canvas
        draw();
      }
      onScroll();
    });
    resizeObserver.observe(canvas);
    fitCanvas(canvas);
    store.start();
    // Start where the page already is, without animating from the top.
    targetFrame = toFrame(current);
    store.setPlayhead(targetFrame);
    window.addEventListener("scroll", onScroll, { passive: true });
    loop = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("scroll", onScroll);
      resizeObserver.disconnect();
      cancelAnimationFrame(loop);
      cancelAnimationFrame(drawRequest);
      store.destroy();
    };
  }, [onProgressChange]);

  // Autoplay / Accessibility Reduced-Motion Support
  useEffect(() => {
    if (!isPlayingAuto) return;
    let request = 0;
    let lastTime = 0;
    // Kept separately because the browser may round the real scroll position.
    let position = window.scrollY;

    const step = (time: number) => {
      const container = containerRef.current;
      if (!container) return;
      const scrollable = container.offsetHeight - window.innerHeight;
      const elapsed = Math.min(0.1, lastTime ? (time - lastTime) / 1000 : 0);
      lastTime = time;
      // Carry on from wherever the visitor has scrolled to.
      if (Math.abs(window.scrollY - position) > 2) position = window.scrollY;
      position += (scrollable * elapsed) / TOUR_SECONDS;
      if (position >= container.offsetTop + scrollable) position = container.offsetTop;
      // "instant" overrides the page's smooth scrolling, which would fight the tour.
      window.scrollTo({ top: position, behavior: "instant" });
      request = requestAnimationFrame(step);
    };

    request = requestAnimationFrame(step);
    return () => cancelAnimationFrame(request);
  }, [isPlayingAuto]);

  return (
    <section
      id="hero"
      ref={containerRef}
      className="relative w-full h-[1400vh] bg-[#0b0d0c]"
      aria-label="Interactive Supermarket Shopping Experience"
    >
      {/* Sticky Fullscreen Viewport */}
      <div className="sticky top-0 left-0 w-full h-screen overflow-hidden select-none">
        {/* Cinematic Canvas Video Surface with GPU composition */}
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
        />

        {/* Subtle Ambient Vignette & Cinema Overlays */}
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-black/85 via-transparent to-black/60" />
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-r from-black/50 via-transparent to-black/50" />

        {/* Dynamic Editorial Content Overlays with 2-scroll plateau retention */}
        <SceneOverlay
          progress={progress}
          onExploreClick={() => {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />

        {/* Minimal Initial Scroll Prompt */}
        <ScrollIndicator progress={progress} />

        {/* Accessibility Play / Pause Floating Toggle */}
        <div className="fixed bottom-10 right-6 sm:right-10 z-30 pointer-events-auto">
          <button
            onClick={() => setIsPlayingAuto(!isPlayingAuto)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/75 border border-white/15 text-[10px] uppercase font-mono tracking-widest text-neutral-300 hover:text-white hover:bg-black/90 transition-colors shadow-xl"
            title={isPlayingAuto ? "Pause Auto-Tour" : "Auto-Play Tour"}
            aria-label={isPlayingAuto ? "Pause Automatic Walkthrough" : "Start Automatic Walkthrough"}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isPlayingAuto ? "bg-emerald-400 animate-pulse" : "bg-neutral-500"
              }`}
            />
            <span>{isPlayingAuto ? "PAUSE TOUR" : "AUTO PLAY"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
