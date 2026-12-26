import { Icon } from "@getpaseo/plugin/client/ui";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { type GestureResponderEvent, type LayoutRectangle, Platform, type PointerEvent, type ScrollView, View } from "react-native";
import { Hit, useUI } from "./ui";

type MeasuredRow = { id: string } & LayoutRectangle;
type Placement = "before" | "after" | "inside";
type Drop = { target: string; placement: Placement };

type Viewport = Pick<LayoutRectangle, "y" | "height">;
type Point = { pageX: number; pageY: number };
type DragEvent = GestureResponderEvent | PointerEvent;
export function mouseDrag(start: Point, next: Point): boolean {
  return Math.hypot(next.pageX - start.pageX, next.pageY - start.pageY) >= 5;
}

export function dropTarget(rows: readonly MeasuredRow[], item: string, x: number, y: number, viewport?: Viewport): Drop | null {
  if (viewport && (y < viewport.y || y >= viewport.y + viewport.height)) return null;
  // Use the full tree width to allow straight vertical drags onto indented rows.
  let left = Infinity,
    right = -Infinity;
  let closest: MeasuredRow | undefined;
  let gap = 7;
  for (const row of rows) {
    left = Math.min(left, row.x);
    right = Math.max(right, row.x + row.width);
    const distance = Math.max(0, row.y - y, y - row.y - row.height);
    if (distance < gap) {
      closest = row;
      gap = distance;
    }
  }
  if (!closest || x < left || x > right || closest.id === item) return null;
  const fraction = (y - closest.y) / closest.height;
  const inside = fraction >= 0.25 && fraction <= 0.75;
  return { target: closest.id, placement: inside ? "inside" : fraction < 0.5 ? "before" : "after" };
}

export interface DragScroll {
  viewport: RefObject<ScrollView | null>;
  onDragging: (dragging: boolean) => void;
}
type DragAreaProps = {
  scroll?: DragScroll | undefined;
  enabled: boolean;
  canDrop: (item: string, target: string, placement: Placement) => boolean;
  onDrop: (item: string, target: string, placement: Placement) => void;
  children: ReactNode;
};

interface Drag {
  direct: boolean;
  active: string | null;
  drop: Drop | null;
  register: (id: string, view: View | null) => void;
  begin: (item: string) => void;
  move: (event: DragEvent) => void;
  release: (event: DragEvent) => void;
  cancel: () => void;
}

const DragContext = createContext<Drag | null>(null);

export function DragArea({ enabled, children, onDrop, canDrop, scroll }: DragAreaProps) {
  const views = useRef(new Map<string, View>());
  const session = useRef<{ item: string; rows: MeasuredRow[]; viewport?: Viewport } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const onDragging = scroll?.onDragging;
  useEffect(() => {
    if (!active || !onDragging) return;
    onDragging(true);
    return () => onDragging(false);
  }, [active, onDragging]);
  const cancel = useCallback(() => {
    session.current = null;
    setActive(null);
    setDrop(null);
  }, []);
  const register = useCallback(
    (id: string, view: View | null) => {
      if (view) views.current.set(id, view);
      else {
        views.current.delete(id);
        if (session.current?.item === id) cancel();
      }
    },
    [cancel],
  );

  function begin(item: string) {
    const rows: MeasuredRow[] = [];
    session.current = { item, rows };
    setActive(item);
    if (scroll) {
      scroll.viewport.current?.getNativeScrollRef()?.measure((_x, _y, _width, height, _pageX, y) => {
        if (session.current?.rows === rows) session.current.viewport = { y, height };
      });
    }
    // Measure on grant because scrolling and expansion change page coordinates.
    for (const [id, view] of views.current) {
      view.measure((_x, _y, width, height, x, y) => {
        if (width > 0 && height > 0) rows.push({ id, x, y, width, height });
      });
    }
  }

  function target({ nativeEvent }: DragEvent): Drop | null {
    const drag = session.current;
    if (!drag || (scroll && !drag.viewport)) return null;
    const { pageX, pageY } = "changedTouches" in nativeEvent ? (nativeEvent.changedTouches[0] ?? nativeEvent) : nativeEvent;
    const hit = dropTarget(drag.rows, drag.item, pageX, pageY, drag.viewport);
    return hit && canDrop(drag.item, hit.target, hit.placement) ? hit : null;
  }

  function move(event: DragEvent) {
    const next = target(event);
    setDrop((previous) => (previous?.target === next?.target && previous?.placement === next?.placement ? previous : next));
  }

  function release(event: DragEvent) {
    const item = session.current?.item;
    const next = target(event);
    cancel();
    if (enabled && item && next && views.current.has(next.target)) onDrop(item, next.target, next.placement);
  }

  const drag = enabled ? { direct: !!scroll, active, drop, register, begin, move, release, cancel } : null;
  return <DragContext.Provider value={drag}>{children}</DragContext.Provider>;
}

// Only the primary action can initiate a drag. Disclosure, + and menu buttons
// remain separate press targets even while the whole row is a drop target.
export function DragHit({ item, ...props }: ComponentProps<typeof Hit> & { item: string | null }) {
  const drag = useContext(DragContext);
  const [mouse, setMouse] = useState<Point | null>(null);
  const dragging = useRef(false);
  if (!item || !drag?.direct) return <Hit {...props} />;

  function release(event: DragEvent) {
    setMouse(null);
    if (!dragging.current) return;
    drag?.release(event);
    // On web a click can still follow mouseup on the source row.
    setTimeout(() => {
      dragging.current = false;
    }, 0);
  }
  function cancel() {
    setMouse(null);
    dragging.current = false;
    drag?.cancel();
  }
  return (
    <View
      style={{ flex: 1, ...(Platform.OS === "web" ? { userSelect: "none" as const } : {}) }}
      onPointerDown={({ target, nativeEvent }) => {
        if (nativeEvent.pointerType !== "mouse" || nativeEvent.button !== 0) return;
        // Keep moves on the original press target, even on a fast drag across rows.
        target.setPointerCapture(nativeEvent.pointerId);
        setMouse({ pageX: nativeEvent.pageX, pageY: nativeEvent.pageY });
      }}
      onPointerMove={(event) => {
        if (!mouse || event.nativeEvent.pointerType !== "mouse") return;
        if (!dragging.current && mouseDrag(mouse, event.nativeEvent)) {
          dragging.current = true;
          drag.begin(item);
        }
        if (dragging.current) drag.move(event);
      }}
      onPointerUp={(event) => {
        if (mouse) release(event);
      }}
      onPointerCancel={() => {
        // A browser can cancel the pointer stream while touch events continue.
        if (mouse) cancel();
      }}
      onTouchMove={(event) => {
        if (dragging.current) drag.move(event);
      }}
      onTouchEnd={release}
      onTouchCancel={cancel}
    >
      <Hit
        {...props}
        onPress={() => {
          if (!dragging.current) props.onPress();
        }}
        // A registered long press consumes a slow mouse click on web.
        onLongPress={
          mouse
            ? undefined
            : () => {
                dragging.current = true;
                drag.begin(item);
              }
        }
      />
    </View>
  );
}

export function DragRow({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const drag = useContext(DragContext);
  const { colors, compact } = useUI();
  const register = drag?.register;
  const ref = useCallback((view: View | null) => register?.(id, view), [register, id]);
  if (!drag) return children;

  const active = drag.active === id;
  const placement = drag.drop?.target === id ? drag.drop.placement : null;
  return (
    <View ref={ref} collapsable={false} style={{ flex: 1, flexDirection: "row", alignItems: "center", opacity: active ? 0.55 : 1 }}>
      {!drag.direct && (
        <View
          accessible
          accessibilityLabel={`Drag ${label}`}
          pointerEvents="box-only"
          style={{
            width: compact ? 30 : 24,
            minHeight: compact ? 38 : 32,
            alignSelf: "stretch",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            ...(Platform.OS === "web" ? { touchAction: "none", userSelect: "none" } : {}),
          }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={() => {
            drag.begin(id);
            return true;
          }}
          onResponderMove={drag.move}
          onResponderTerminationRequest={() => false}
          onResponderTerminate={drag.cancel}
          onResponderRelease={drag.release}
        >
          <Icon name="GripVertical" size={18} color={active ? colors.accent : colors.foregroundMuted} />
        </View>
      )}
      {children}
      {placement && (
        <View
          pointerEvents="none"
          style={[
            { position: "absolute", left: 0, right: 0, borderColor: colors.accent },
            placement === "inside"
              ? { top: 0, bottom: 0, borderWidth: 2, borderRadius: 8 }
              : { borderTopWidth: 3, ...(placement === "before" ? { top: 0 } : { bottom: 0 }) },
          ]}
        />
      )}
    </View>
  );
}
