/* global localLooks,things,arrangeThings,concealed,currentPlayer,syncClips,prioritize,feedOrder,storyTopics,preferences,route,posts,faces,isClip,expandedPosts,main,dlg,nav,dev,authorDesk,dismissPanel,stack,back,go,positions,act,attemptPlay,paused,mediaTouch,cancelMediaTap */
// Adapter for the frozen LORECO 1d9ee91 demo only. No access to the production API.
// The app renders the timeline. Existing dialogs and destinations keep their original controllers.
(() => {
  const onFeed = () => route === "feed" || route === "subs";
  const channel = "loreco.feed.v1";
  const send = (payload) => {
    const message = JSON.stringify({ channel, ...payload });
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message);
    else if (parent !== window) parent.postMessage(message, location.origin);
  };
  // Only Expo Video plays in the inline timeline. Full-screen reels keep their own player.
  const mount = window.mountFeed;
  window.mountFeed = () => {
    if (route !== "feed") mount();
  };
  // The same native tab strip overlays the player on all five destinations.
  let lastReel;
  let inlineTrack;
  window.lorecoSoundChanged = audioChoice => {
    if(!covered && route.startsWith("video:"))send({mode:"page",route,cart:0,audioChoice});
  };
  const cursor = ({target:v}) => {
    if(!v.matches?.(".watching video")||!route.startsWith("video:")||!v.readyState||v.seeking)return;
    const id=Number(v.dataset.id);
    if(route.split(":")[1]===String(id))
      send({mode:"page",route,cart:0,cursor:{id,at:v.currentTime}});
  };
  main.addEventListener("timeupdate",cursor,true);
  main.addEventListener("pause",cursor,true);
  let order;
  let initialized = false,
    last = "",
    scheduled = false;
  const text = (root, selector) => root.querySelector(selector)?.textContent.trim() || "";
  function describe(entry) {
    const id = Number(entry.dataset.post);
    const [author, file, caption, , tile] = posts[id];
    return {
      id,
      author,
      name: text(entry, ".byline b"),
      time: isClip(id) && !authorDesk.local(id) ? "" : text(entry, ".byline small"),
      avatar: faces[author],
      file,
      caption,
      tile,
      video: isClip(id),
      products: [],
      // These cached cards can be reused after logout. Authenticated
      // reactions are rendered separately from the active buyer's Social.
      likes: "",
      comments: "",
      liked: false,
      saved: false,
      expanded: expandedPosts.has(id),
      tune: file.startsWith("look-") ? "" : text(entry, ".tuneCredit"),
      sounding: !!entry.querySelector(".photoAudio[aria-pressed=true]"),
    };
  }
  function sync() {
    scheduled = false;
    if (!initialized) {
      if (main.querySelector("[data-boot]") || !main.childElementCount) return;
      initialized = true;
      if (route === "interests") {
        main.querySelector('[data-a="skipInterests"]')?.click();
        return schedule();
      }
    }
    const entries = onFeed() ? Array.from(main.querySelectorAll("article.entry")) : [];
    // For custom, hidden or empty feeds use the original page, including its recovery controls.
    // Keep the same order while navigating back. Do not record the invisible web timeline as viewed.
    if (route === "feed" && entries.length) {
      if (!order)
        order = new Map(
          prioritize(feedOrder, (j) => storyTopics[j], preferences).map((n, i) => [n, i]),
        );
      entries.sort(
        (a, b) => (order.get(+a.dataset.post) ?? -1) - (order.get(+b.dataset.post) ?? -1),
      );
    }
    const native =
      route === "feed" &&
      entries.length &&
      entries.every((e) => e.querySelector(".byline") && Number(e.dataset.post) < feedOrder.length);
    const mode = !native ? "page" : dlg.open ? "sheet" : "feed";
    document.documentElement.classList.toggle("overlay", mode === "sheet");
    const reels = route.startsWith("video:");
    if (reels) lastReel = route;
    nav.style.visibility = reels ? "hidden" : "";
    const payload = {
      reelPanel: reels && dlg.open,
      mode,
      route,
      cart: Number(nav.querySelector("[data-a=cart]")?.dataset.total || 0),
    };
    Object.assign(payload, handoff.snapshot());
    if (native) payload.posts = entries.map(describe);
    const key = JSON.stringify(payload);
    if (key !== last) {
      last = key;
      send(payload);
    }
  }
  function schedule() {
    if (!scheduled) {
      scheduled = true;
      setTimeout(sync, 0);
    }
  }
  const observer = new MutationObserver(schedule);
  observer.observe(dev, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "aria-expanded", "aria-pressed", "data-total"],
  });
  const handoff = window.installHandoff(schedule);
  // Metadata, not the dimensions of a cover image, determines the crop.
  function fitReel(media, width, height) {
    if (!media.closest(".slide") || !width || !height) return;
    media.style.objectFit = "contain";
    const poster = media.parentElement.querySelector(".firstFrame");
    if (poster) poster.style.objectFit = media.style.objectFit;
  }
  main.addEventListener(
    "loadedmetadata",
    ({ target }) => {
      if (target.tagName === "VIDEO") fitReel(target, target.videoWidth, target.videoHeight);
    },
    true,
  );
  main.addEventListener(
    "load",
    ({ target }) => {
      if (
        target.matches?.("img.firstFrame") &&
        !target.parentElement.querySelector("video")?.videoWidth
      )
        fitReel(target, target.naturalWidth, target.naturalHeight);
    },
    true,
  );
  let covered = false;
  window.lorecoReturnToFeed = () => {
    if (!covered && !dlg.open && route.startsWith("video:"))
      send({ mode: "page", route, cart: 0, reel: "feed" });
  };
  main.addEventListener(
    "play",
    (event) => {
      if (covered && event.target.matches(".watching video")) {
        event.target.pause();
      }
    },
    true,
  );
  // Catch legacy guest actions that were not initiated by a product tag.
  // The host owns the only sign-in form for embedded buyer sessions.
  window.lorecoOpenAccount = () => {
    if (!window.lorecoBuyerTabs || !(window.ReactNativeWebView || parent !== window)) return false;
    if (dlg.open) dismissPanel();
    send({ mode: "page", route, cart: 0, entry: { kind: "buyer", section: "account" } });
    return true;
  };
  window.lorecoTabSwipe = (swipe) => {
    if (!covered && !dlg.open && route.startsWith("video:"))
      send({ mode: "page", route, cart: 0, swipe });
  };
  window.lorecoReelAction = (action) => {
    const source = main.querySelector(".watching video")?.dataset.id;
    const request = () =>
      send({
        mode: "page",
        route,
        cart: 0,
        reel: action,
        source: source === undefined ? undefined : Number(source),
      });
    if (
      (window.ReactNativeWebView || route.startsWith("video:")) &&
      /^(?:share|shareItem|shareProfile:(?:author|brand)):[0-9]+$/.test(action)
    ) {
      request();
      return true;
    }
    if (
      !window.lorecoNetwork &&
      route.startsWith("video:") &&
      /^(?:(?:like|save|talk|clipFollow|author|double|quick|share|item|more|idea:tune):[0-9]+|account|cart|orders|catalog|search|checkout|subs)$/.test(
        action,
      )
    ) {
      request();
      return true;
    }
    if (
      !window.lorecoNetwork ||
      !route.startsWith("video:") ||
      !/^(like|save|talk|clipFollow|author|double|more):[0-9]+$/.test(action)
    )
      return false;
    request();
    return true;
  };
  function receive(message) {
    if (message?.channel !== channel || !initialized) return;
    const { action, id, position } = message;
    if(action==="soundPreference"){
      window.lorecoSound=message.marked===true;
      currentPlayer?.setSound(window.lorecoSound);
      return;
    }
    if (action === "insets") {
      dev.style.setProperty("--nativeTop", message.top + "px");
      dev.style.setProperty("--nativeBottom", message.bottom + "px");
      return;
    }
    if (action === "openClip" && Number.isInteger(id) && isClip(id)) {
      if(inlineTrack!==undefined){authorDesk.endTune();inlineTrack=undefined}
      // Explicit opens follow the inline post. Tab returns keep the parked player unchanged.
      const at = Number.isFinite(position) && position >= 0 ? position : 0;
      paused.delete(id);
      positions.set(id, at);
      if (route !== "video:" + id) go("video:" + id, true);
      else {
        const video = main.querySelector(".watching video");
        if (video) {
          if (video.readyState) video.currentTime = at < video.duration ? at : 0;
          if (!covered) attemptPlay(video);
        }
      }
      return schedule();
    }
    // Only rebuild the embedded legacy feed if the guest actually needs it.
    if (
      route.startsWith("video:") &&
      covered &&
      /^(refreshFeed|(?:reveal|ccAudio):[0-9]+)$/.test(action)
    )
      go("feed", true);
    if (action === "refreshFeed") {
      if (route === "feed" && !dlg.open) {
        order = undefined;
        last = "";
        go("feed", true);
        schedule();
      }
      return;
    }
    if (action === "reels") {
      if(inlineTrack!==undefined){authorDesk.endTune();inlineTrack=undefined}
      if (!posts.some(p=>p[1].endsWith(".mp4"))) return;
      if (!route.startsWith("video:")) go(lastReel || "video:" + (localLooks ? feedOrder.find(i=>isClip(i)) : posts.findIndex((_,i)=>isClip(i))), true);
      return schedule();
    }
    if (action === "cover") {
      const changed = covered !== message.marked;
      window.lorecoCovered = covered = message.marked;
      currentPlayer?.cover(covered, message.leaving);
      if (!changed) return;
      const video = main.querySelector(".watching video");
      if (covered) {
        // A tab switch ends the double-tap window. Commit a pending pause
        // before the automatic pause can turn it into a request to play.
        if (
          video &&
          mediaTouch?.zone === video.parentElement &&
          mediaTouch.control?.dataset.a === "play"
        ) {
          const control = mediaTouch.control;
          cancelMediaTap();
          if (video.paused) paused.delete(Number(video.dataset.id));
          else act("play", control);
        }
        video?.pause();
      } else {
        if (video && !paused.has(Number(video.dataset.id))) attemptPlay(video);
      }
      return;
    }
    if (action === "offers") {
      if (JSON.stringify(window.lorecoOffers) === JSON.stringify(message.offers)) return;
      window.lorecoOffers = message.offers;
      for (const slide of main.querySelectorAll(".slide[data-post]")) {
        const id = Number(slide.dataset.post);
        if (authorDesk.local(id) || concealed.has(id) || !authorDesk.visible(id)) continue;
        const old = slide.querySelector(".goodsLayer");
        const offset = old?.querySelector(".goodsRow")?.scrollLeft || 0;
        const html = things(id);
        if (old) old.outerHTML = html;
        else if (html) slide.insertAdjacentHTML("beforeend", html);
        if (!html) {
          expandedPosts.delete(id);
          slide.querySelector(".storyText")?.classList.remove("lift");
        } else if (expandedPosts.has(id)) {
          const layer = slide.querySelector(".goodsLayer");
          const row = layer.querySelector(".goodsRow");
          arrangeThings(layer, row, id);
          row.scrollLeft = offset;
        }
      }
      return;
    }
    if (action === "network") {
      window.lorecoBuyerTabs = message.buyerTabs;
      window.lorecoNetwork = message.network;
      if (route.startsWith("video:")) syncClips();
      return;
    }
    if (handoff.receive(message)) {
      return schedule();
    }
    if(action==="silence:"+id&&inlineTrack===id){
      inlineTrack=undefined;
      if(onFeed()||covered) authorDesk.endTune();
      return;
    }
    if(action==="music:"+id && Number.isInteger(id) && (onFeed()||covered)){
      const tune=authorDesk.inspiration.song(id);
      if(tune){
        inlineTrack=id;
        authorDesk.playTune(tune,position||0);
      }
      return;
    }
    if (action === "back") {
      if (dlg.open) dismissPanel();
      else if (stack.length) back();
      else go("feed", true);
      return schedule();
    }
    if (action === "home") {
      if (dlg.open) dlg.close();
      go("feed", true);
      return schedule();
    }
    if (
      !onFeed() ||
      dlg.open ||
      !/^(feed|subs|catalog|search|account|cart|(?:author|like|save|more|talk|share|quick|item|reveal|video|ccAudio|idea:tune):[0-9]+)$/.test(
        action,
      )
    )
      return;
    const scope = Number.isInteger(id)
      ? main.querySelector('article[data-post="' + id + '"]')
      : dev;
    const trigger = scope?.querySelector('button[data-a="' + action + '"]');
    if (!trigger) return;
    if (scope !== dev && !action.startsWith("like:") && !action.startsWith("save:")) {
      const media = scope.querySelector(".mediaBox");
      main.scrollTop += media.getBoundingClientRect().top - main.getBoundingClientRect().top - 100;
      if (Number.isFinite(position)) positions.set(id, position);
    }
    act(action, trigger, false);
    schedule();
  }
  window.addEventListener("message", (event) => {
    if (event.origin === location.origin && event.source === parent) receive(event.data);
  });
  window.receiveFeedCommand = receive;
  schedule();
})();
