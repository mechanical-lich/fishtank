// A pan-and-zoom view onto the tank.
//
// Pure geometry, no canvas: the camera holds a centre in world units and a zoom
// in screen pixels per world unit, and converts between the two spaces.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// The floor is low because tank size is configurable: a very wide tank still
// has to fit on screen in one piece when asked to.
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

export class Camera {
    constructor({ x = 0, y = 0, zoom = 1 } = {}) {
        this.x = x;
        this.y = y;
        this.zoom = zoom;
    }

    /** Width and height of the visible world region at the current zoom. */
    viewSize(viewport) {
        return { width: viewport.width / this.zoom, height: viewport.height / this.zoom };
    }

    worldToScreen(worldX, worldY, viewport) {
        return {
            x: (worldX - this.x) * this.zoom + viewport.width / 2,
            y: (worldY - this.y) * this.zoom + viewport.height / 2,
        };
    }

    screenToWorld(screenX, screenY, viewport) {
        return {
            x: (screenX - viewport.width / 2) / this.zoom + this.x,
            y: (screenY - viewport.height / 2) / this.zoom + this.y,
        };
    }

    /** The world-space rectangle currently on screen. */
    visibleBounds(viewport) {
        const { width, height } = this.viewSize(viewport);
        return {
            left: this.x - width / 2,
            top: this.y - height / 2,
            right: this.x + width / 2,
            bottom: this.y + height / 2,
        };
    }

    /** The zoom at which the whole tank is on screen. */
    static fitZoom(tank, viewport, padding = 0.98) {
        return Math.min(
            Math.min(viewport.width / tank.width, viewport.height / tank.height) * padding,
            MAX_ZOOM,
        );
    }

    /** Zoom so the whole tank is visible at once. */
    fit(tank, viewport, padding = 0.98) {
        this.zoom = Camera.fitZoom(tank, viewport, padding);
        this.x = tank.width / 2;
        this.y = tank.height / 2;
        return this;
    }

    /**
     * Zoom so the tank fills the view with no empty margins, leaving the long
     * axis to scroll. This is the side-on aquarium view: on a phone held
     * upright the water reaches both edges and you pan along the tank.
     */
    cover(tank, viewport, focusX = tank.width / 2) {
        this.zoom = clamp(
            Math.max(viewport.width / tank.width, viewport.height / tank.height),
            MIN_ZOOM, MAX_ZOOM,
        );
        this.x = focusX;
        this.y = tank.height / 2;
        return this.clampToTank(tank, viewport);
    }

    /** Zoom about a fixed screen point, so the world under the cursor stays put. */
    zoomAt(factor, screenX, screenY, viewport, tank = null) {
        const before = this.screenToWorld(screenX, screenY, viewport);
        this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
        const after = this.screenToWorld(screenX, screenY, viewport);
        this.x += before.x - after.x;
        this.y += before.y - after.y;
        if (tank) this.clampToTank(tank, viewport);
        return this;
    }

    /**
     * Keep the tank filling the view. On an axis where the tank is smaller than
     * the viewport, centre it rather than letting it drift against an edge.
     */
    clampToTank(tank, viewport) {
        const { width, height } = this.viewSize(viewport);

        this.x = width >= tank.width
            ? tank.width / 2
            : clamp(this.x, width / 2, tank.width - width / 2);

        this.y = height >= tank.height
            ? tank.height / 2
            : clamp(this.y, height / 2, tank.height - height / 2);

        return this;
    }

    /** Move by a screen-space drag. */
    panByScreen(dx, dy, tank, viewport) {
        this.x -= dx / this.zoom;
        this.y -= dy / this.zoom;
        if (tank) this.clampToTank(tank, viewport);
        return this;
    }

    /** Ease toward a world point, for following a fish. */
    follow(worldX, worldY, smoothing, tank, viewport) {
        this.x += (worldX - this.x) * smoothing;
        this.y += (worldY - this.y) * smoothing;
        if (tank) this.clampToTank(tank, viewport);
        return this;
    }
}
