/* global sharedProductCount, positions, paused, signedIn, displayName, validPhoto, myPhoto, following, likes, saved, viewed, purchase, afterSales, nextDelivery, deliveryHint, notices, savedMeta, goods, personalRead, personalWrite, recommendations, dismissPanel */
/* global currentPlayer,dlg,main,nav,route,act,go,shoppingData,shoppingKey,readShopping,bookmarks,storeSocial,angles,stack,posts,isBlocked,concealed,authorDesk */
// Boundary with the remaining social pages. No cart writes for normal browsing.
window.installHandoff = (schedule) => {
  let pending,
    anchor,
    first = true,
    count,
    completed = false;
  let owner,
    scope = 0;
  // Do not transfer contact data, credentials, addresses or payment details.
  function buyerState(hidden, excluded) {
    if (owner !== shoppingKey) {
      owner = shoppingKey;
      scope++;
    }
    const visible = (i) => posts[i] && !hidden.includes(posts[i][0]) && !excluded.includes(i);
    const orders = signedIn
      ? purchase.orders.map((o) => {
          const j = afterSales.journal(o),
            packs = nextDelivery(o, j),
            totals = j.totals();
          const info = packs.map(
            (p) => (j.book.packs.length > 1 ? j.book.title(p) + " · " : "") + deliveryHint(o, p),
          );
          if (totals.review) info.push("Возврат на рассмотрении · " + totals.review + " ₽");
          if (totals.bank) info.push("Ожидает зачисления " + totals.bank + " ₽");
          if (j.refund()) info.push("Возвращено " + j.refund() + " ₽");
          return {
            id: o.id,
            date: o.created ? new Date(o.created).toLocaleDateString("ru-RU") : "",
            status: j.title(),
            active: !!(
              packs.length ||
              totals.review ||
              totals.bank ||
              j.book.due() ||
              j.claims.some((c) => !["paid", "rejected"].includes(c.stage))
            ),
            info,
            total: o.total,
            items: o.items.map(({ id, size, quantity, unit }) => ({ id, size, quantity, unit })),
          };
        })
      : [];
    const ids = [...bookmarks].filter((id) => goods[id]);
    return {
      scope,
      signed: signedIn,
      name: signedIn ? displayName() : "Гость",
      avatar: signedIn && validPhoto(myPhoto) ? myPhoto : "",
      library: {
        saved: ids,
        notes: Object.fromEntries(
          ids.map((id) => {
            const { size, unit } = savedMeta(id);
            return [id, { size, price: unit || goods[id][2] }];
          }),
        ),
      },
      suggestions: [
        ...new Set(
          recommendations
            .list()
            .filter(visible)
            .map((i) => posts[i][0]),
        ),
      ].slice(0, 3),
      following: [...following].filter(
        (key) => !key.startsWith("author:") || !hidden.includes(+key.split(":")[1]),
      ),
      likes: [...likes].reverse().filter(visible),
      publications: [...saved].filter(visible),
      recent: signedIn
        ? viewed
            .preview()
            .slice(0, 8)
            .map((k) => +k.split(":")[1])
        : [],
      orders,
      unread: signedIn && notices.unread(),
    };
  }
  const button = (root, action) =>
    [...root.querySelectorAll("button[data-a]")].find((b) => b.dataset.a === action);
  const enter = (kind, id, post) => {
    pending = { kind, id, post, search: kind === "search", description: false, photo: 0 };
    if (kind === "search") pending.kind = "catalog";
    schedule();
  };
  document.addEventListener(
    "click",
    (event) => {
      const el = event.target.closest?.("button[data-a]");
      if (!el || el.disabled || !event.isTrusted) return;
      const [kind, n] = el.dataset.a.split(":");
      if ((kind === "account" && (!n || n === "saved" || n === "products")) || kind === "orders") {
        if (!main.contains(el) && !nav.contains(el) && !dlg.contains(el)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (dlg.open) dlg.close();
        if (anchor) {
          const old = anchor;
          anchor = null;
          stack.length = old.depth;
          go(old.route, true, old.y, -1);
        }
        pending = {
          kind: "buyer",
          section: kind === "orders" ? "orders" : n ? "saved" : "account",
        };
        schedule();
        return;
      }
      if (!["item", "quick", "catalog", "search", "cart"].includes(kind)) return;
      if ((kind === "item" || kind === "quick") && (!/^\d+$/.test(n) || +n >= sharedProductCount || !goods[+n])) return;
      if (!main.contains(el) && !nav.contains(el) && !dlg.contains(el)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const source = el.closest("[data-post]")?.dataset.post;
      const slide = el.closest(".slide");
      if (slide && (!slide.classList.contains("watching") || !currentPlayer?.acceptsItem(+source)))
        return;
      enter(kind, n === undefined ? undefined : +n, source === undefined ? undefined : +source);
    },
    true,
  );
  function badge() {
    const b = button(nav, "cart");
    if (!b || count == null) return;
    if (b.dataset.total === String(count)) return;
    b.dataset.total = String(count);
    b.querySelector(".countBadge")?.remove();
    if (count) {
      const i = document.createElement("i");
      i.className = "countBadge";
      i.textContent = String(count);
      b.append(i);
    }
    b.setAttribute("aria-label", "Корзина, товаров " + count);
  }
  function snapshot() {
    const state = {
      hidden: [0, 1, 2, 3].filter(isBlocked),
      excluded: posts.flatMap((_, j) => (concealed.has(j) || !authorDesk.visible(j) ? [j] : [])),
    };
    state.buyer = buyerState(state.hidden, state.excluded);
    if (first) {
      first = false;
      if (shoppingKey === "loreco.demo.shopping.v1.guest") {
        const { cart, selected, sources } = JSON.parse(shoppingData());
        state.initial = {
          cart: {
            lines: cart.map((l) => ({
              id: l.id,
              size: l.size,
              quantity: l.quantity,
              post: sources[l.key],
            })),
            selected: Object.fromEntries(selected),
          },
          ...state.buyer.library,
        };
      }
    }
    if (pending) {
      if (
        pending.post === undefined ||
        !route.startsWith("video:") ||
        currentPlayer?.acceptsItem(pending.post)
      )
        state.entry = pending;
      pending = undefined;
    }
    if (anchor && route.startsWith("success:") && !completed) {
      state.complete = true;
      completed = true;
    }
    if (
      anchor &&
      !dlg.open &&
      (route === anchor.route ||
        (anchor.buyer && route.startsWith("account")) ||
        route === "feed" ||
        route === "cart" ||
        route === "catalog" ||
        route.startsWith("item:"))
    ) {
      const saved = anchor;
      anchor = null;
      state.exit = true;
      if (route !== saved.route) {
        stack.length = saved.depth;
        go(saved.route, true, saved.y, -1);
      }
    }
    badge();
    return state;
  }
  function receive(m) {
    if (m.action === "badge") {
      count = m.count;
      badge();
      return true;
    }
    if (m.action === "recordView") {
      if (signedIn && goods[m.id]) Promise.resolve(viewed.record(m.id)).then(schedule);
      return true;
    }
    if (m.action === "mark" || m.action === "markPost") {
      const post = m.action === "markPost";
      if (!Number.isInteger(m.id) || !(post ? posts : goods)[m.id]) return true;
      const set = post ? saved : bookmarks,
        before = [...set];
      set.delete(m.id);
      if (m.marked) {
        const next = [...set];
        next.splice(m.index ?? next.length, 0, m.id);
        set.clear();
        next.forEach((n) => set.add(n));
      }
      if (!storeSocial()) {
        set.clear();
        before.forEach((n) => set.add(n));
        return true;
      }
      if (!post && signedIn) {
        const notes = personalRead("saveDetails", {}) || {};
        if (m.info) notes[m.id] = { size: m.info.size, unit: m.info.price };
        else delete notes[m.id];
        personalWrite("saveDetails", notes);
      }
      return true;
    }
    if (m.action === "returnPost") {
      go("video:" + m.id);
      return true;
    }
    if (m.action !== "visit") return false;
    const a = m.target;
    if (
      /^(?:workspace|profileMenu|accountLogin|settings|notices|recent|interests|people|listHome|unfollow:(?:brand|author):[0-9]+|receipt:[0-9]+)$/.test(
        a,
      )
    ) {
      if (dlg.open) dismissPanel();
      anchor = { route, depth: stack.length, y: main.scrollTop, buyer: true };
      go("account");
      if (a.startsWith("receipt:")) {
        if (signedIn && purchase.find(+a.split(":")[1])) go(a);
      } else act(a, button(main, a));
      return true;
    }
    if (
      !/^(?:checkout|account|(?:post|video|brand|bloggers|shareItem|large|watch):\d+|author:\d+(?::shop)?|questions:\d+:\d+)$/.test(
        a,
      )
    )
      return false;
    anchor = { route, depth: stack.length, y: main.scrollTop };
    completed = false;
    if (a === "checkout") {
      const data = JSON.parse(shoppingData());
      data.cart = m.lines;
      data.lineRefs = {};
      data.selected = [];
      data.sources = Object.fromEntries(m.lines.map((l) => [l.id + "-" + l.size, l.post]));
      readShopping(JSON.stringify(data));
      go("cart");
      act("checkout", button(main, "checkout"));
    } else if (/^(large|questions|watch|shareItem|bloggers):/.test(a)) {
      angles.set(m.id, m.position || 0);
      go("item:" + m.id);
      act(a, button(main, a));
    } else if (a.startsWith("video:") && Number.isFinite(m.position) && m.position >= 0) {
      const id = Number(a.split(":")[1]);
      positions.set(id, m.position);
      paused.delete(id);
      go(a);
    } else go(a);
    return true;
  }
  return { receive, snapshot };
};
