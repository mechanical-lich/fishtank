import { SwimBody } from '../src/sim/body.js';
import { applyActions } from '../src/sim/actions.js';
import { Tank } from '../src/tank/tank.js';

export const DT = 1 / 60;

/** A tank with a flat floor near the bottom and nothing else in the way. */
export const openTank = (overrides = {}) => new Tank({
    widthTiles: 60,
    heightTiles: 30,
    tileSize: 16,
    seed: 5,
    terrain: { waterFraction: 0.95, roughness: 0, rockiness: 0, plantDensity: 0 },
    ...overrides,
});

/** A body built from explicit numbers, so each test isolates one variable. */
export function makeBody({
    x = 200, y = 100, heading = 0,
    volume = 200, length = 30, height = 14,
    tissueDensity = 1.02, bladderCapacity = 0.08, bladderResponse = 5,
    turnAgility = 1, thrust = 900, forwardDrag = 0.25, lateralDrag = 2.4,
} = {}) {
    return new SwimBody({
        x, y, heading,
        physical: {
            volume,
            mass: volume * tissueDensity,
            length, height,
            frontalArea: height,
            lateralArea: length,
            forwardDrag, lateralDrag,
            thrust,
        },
        physiology: { bladderCapacity, bladderResponse, turnAgility, tissueDensity, thrustPower: 1 },
    });
}

/** Hold a set of actions for a stretch of time. */
export function drive(body, tank, actions, seconds) {
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i++) {
        applyActions(body, actions, DT);
        body.step(tank, DT);
    }
    return body;
}
