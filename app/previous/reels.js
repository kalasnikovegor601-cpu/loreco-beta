// A reel session belongs to the mounted player. No account state, telemetry or persistence.
class ReelSession {
  constructor(ids, selected) {
    this.ids = [...new Set(ids)];
    this.index = this.ids.indexOf(selected);
    if (this.index < 0) {
      this.ids.unshift(selected);
      this.index = 0;
    }
    this.forward = 0;
    this.audible = false;
  }

  at(delta) {
    return this.ids[this.index + delta];
  }

  commit(delta) {
    if (Math.abs(delta) !== 1 || this.at(delta) === undefined) return false;
    this.index += delta;
    this.forward = delta > 0 ? this.forward + 1 : 0;
    return true;
  }

  offset(pixels, height) {
    // Don't pull a blank neighbour on screen at either end.
    if (this.at(-Math.sign(pixels)) === undefined) return 0;
    return Math.max(-height, Math.min(height, pixels));
  }

  reveal() {
    this.forward = 0;
  }

  static release(distance, height, velocity, elapsed, cancelled) {
    if (cancelled || !height || !distance) return 0;
    const flick =
      Math.abs(distance) > 20 &&
      elapsed < 100 &&
      Math.abs(velocity) > 0.55 &&
      velocity * distance > 0;
    return flick || Math.abs(distance) >= height * 0.18 ? -Math.sign(distance) : 0;
  }
}

// WheelEvent has no cross-browser gesture-end marker. Latch the first
// transition until the trackpad has been quiet, including inertial events.
class ReelWheel {
  last = -Infinity;
  x = 0;
  y = 0;
  consumed = false;

  push({ timeStamp, deltaMode, deltaX, deltaY }, width, blocked) {
    if (timeStamp - this.last > 180) {
      this.x = this.y = 0;
      this.consumed = false;
    }
    this.last = timeStamp;
    if (blocked) this.consumed = true;
    if (this.consumed) return;
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? width : 1;
    this.x -= deltaX * unit;
    this.y += deltaY * unit;
    const x = Math.abs(this.x), y = Math.abs(this.y);
    if (x > y) {
      if (x < 1.5 * y || x < Math.max(52, width * 0.22)) return;
      this.consumed = true;
      return { dx: this.x };
    }
    if (y <= 26) return;
    this.consumed = true;
    return { dy: this.y };
  }
}

// Render supplied captions as text, never as markup. A clip without cues gets no placeholder.
function bindReelCaptions(slide, video) {
  const story = slide.querySelector(".storyText");
  if (!story || !video.textTracks || slide.dataset.captionsBound) return;
  slide.dataset.captionsBound = "true";
  const caption = document.createElement("span");
  caption.className = "reelCaption";
  caption.hidden = true;
  story.prepend(caption);
  const bind = () => {
    const tracks = Array.from(video.textTracks).filter(
      (t) => t.kind === "captions" || t.kind === "subtitles",
    );
    const track = tracks.find((t) => t.language?.startsWith("ru")) || tracks[0];
    if (!track) return;
    track.mode = "hidden";
    const render = () => {
      caption.textContent = Array.from(track.activeCues || [], (cue) => cue.text)
        .join(" ")
        .trim();
      caption.hidden = !caption.textContent;
    };
    track.oncuechange = render;
    render();
  };
  video.textTracks.addEventListener("addtrack", bind);
  bind();
}

function reelEndOptions(restart, home) {
  const group = document.createElement("div");
  group.className = "reelEnd";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Конец подборки");
  for (const [text, run] of [
    ["Сначала", restart],
    ["В ленту", home],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.onclick = (event) => {
      event.stopPropagation();
      run();
    };
    group.append(button);
  }
  return group;
}
window.LorecoReels = { ReelSession, ReelWheel, bindReelCaptions, reelEndOptions };
