import { Icon } from "@getpaseo/plugin/client/ui";
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import { type GestureResponderEvent, type LayoutRectangle, Platform, View } from "react-native";
import { useUI } from "./ui";

interface Row {
  id: string;
  folder: boolean;
}
type MeasuredRow = Row & LayoutRectangle;
type Placement = "before" | "after" | "inside";
type Drop = { target: string; placement: Placement };

export function dropTarget(rows: readonly MeasuredRow[], item: string, x: number, y: number): Drop | null {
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
  const inside = closest.folder && fraction >= 0.25 && fraction <= 0.75;
  return { target: closest.id, placement: inside ? "inside" : fraction < 0.5 ? "before" : "after" };
}

type DragAreaProps = {
  enabled: boolean;
  onDrop: (item: string, target: string, placement: Placement) => void;
  children: ReactNode;
};

interface Drag {
  active: string | null;
  drop: Drop | null;
  register: (id: string, folder: boolean, view: View | null) => void;
  begin: (item: string) => void;
  move: (event: GestureResponderEvent) => void;
  release: (event: GestureResponderEvent) => void;
  cancel: () => void;
}

const DragContext = createContext<Drag | null>(null);

export function DragArea({ enabled, children, onDrop }: DragAreaProps) {
  const views = useRef(new Map<string, { folder: boolean; view: View }>());
  const session = useRef<{ item: string; rows: MeasuredRow[] } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const register = useCallback((id: string, folder: boolean, view: View | null) => {
    if (view) views.current.set(id, { folder, view });
    else views.current.delete(id);
  }, []);

  function begin(item: string) {
    const rows: MeasuredRow[] = [];
    session.current = { item, rows };
    setActive(item);
    // Measure on grant because scrolling and expansion change page coordinates.
    for (const [id, { folder, view }] of views.current) {
      view.measure((_x, _y, width, height, x, y) => {
        if (width > 0 && height > 0) rows.push({ id, folder, x, y, width, height });
      });
    }
  }

  function target({ nativeEvent }: GestureResponderEvent): Drop | null {
    const drag = session.current;
    if (!drag) return null;
    const { pageX, pageY } = nativeEvent.changedTouches?.[0] ?? nativeEvent;
    return dropTarget(drag.rows, drag.item, pageX, pageY);
  }

  function move(event: GestureResponderEvent) {
    const next = target(event);
    setDrop((previous) => (previous?.target === next?.target && previous?.placement === next?.placement ? previous : next));
  }

  function cancel() {
    session.current = null;
    setActive(null);
    setDrop(null);
  }

  function release(event: GestureResponderEvent) {
    const item = session.current?.item;
    const next = target(event);
    cancel();
    if (enabled && item && next && views.current.has(next.target)) onDrop(item, next.target, next.placement);
  }

  const drag = enabled ? { active, drop, register, begin, move, release, cancel } : null;
  return <DragContext.Provider value={drag}>{children}</DragContext.Provider>;
}

export function DragRow({ id, folder, label, children }: Row & { label: string; children: ReactNode }) {
  const drag = useContext(DragContext);
  const { colors, compact } = useUI();
  const register = drag?.register;
  const ref = useCallback((view: View | null) => register?.(id, folder, view), [register, id, folder]);
  if (!drag) return children;

  const active = drag.active === id;
  const placement = drag.drop?.target === id ? drag.drop.placement : null;
  return (
    <View ref={ref} collapsable={false} style={{ flex: 1, flexDirection: "row", alignItems: "center", opacity: active ? 0.55 : 1 }}>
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
