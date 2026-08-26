// A structure that releases chemicals when neural activity crosses a threshold.
// The mirror image of a receptor: receptors consume chemicals to drive neurons,
// emitters consume neural activity to produce chemicals.

export class Neuroemitter {
    constructor({ id, chemicalName, emissionRate = 0, threshold = 0, accumulatedActivation = 0 } = {}) {
        this.id = id;
        this.chemicalName = chemicalName;
        this.emissionRate = emissionRate;
        this.threshold = threshold;

        // Persisted: when this was transient, a brain saved between receiving
        // input and emitting silently dropped the pending charge.
        this.accumulatedActivation = accumulatedActivation;
    }

    receiveInput(input) {
        this.accumulatedActivation += input;
    }

    /** Emit if the threshold is met, then reset. Returns the amount emitted. */
    step(dt) {
        let emission = 0;
        if (this.accumulatedActivation >= this.threshold) {
            emission = this.accumulatedActivation * this.emissionRate * dt;
        }
        this.accumulatedActivation = 0;
        return emission;
    }

    reset() {
        this.accumulatedActivation = 0;
    }
}
