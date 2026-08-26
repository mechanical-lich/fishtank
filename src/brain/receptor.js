// A receptor consumes a chemical from a shared pool and drives a target.

export const EXCITATORY = 'excitatory';
export const INHIBITORY = 'inhibitory';

export const TARGET_NEURON = 'neuron';
export const TARGET_MODULATOR = 'modulator';

export class ChemicalReceptor {
    constructor({
        chemicalName, uptakeRate = 0, receptorType = EXCITATORY,
        target, targetType = TARGET_NEURON, threshold = 0,
        outputNormalizationMin = 0, outputNormalizationMax = 0,
    } = {}) {
        this.chemicalName = chemicalName;
        this.uptakeRate = uptakeRate;
        this.receptorType = receptorType;
        this.target = target;
        this.targetType = targetType;
        this.threshold = threshold;
        // When both are 0 the raw uptake is forwarded; otherwise the output is
        // normalized to 0..1 across this concentration range.
        this.outputNormalizationMin = outputNormalizationMin;
        this.outputNormalizationMax = outputNormalizationMax;
    }

    /**
     * How much to deliver to the target, and how much of the pool that costs.
     * Does not mutate the chemistry map — the caller subtracts, and only if it
     * actually found the target.
     *
     * @returns {{output: number, consumed: number}}
     */
    getOutput(chemistry, dt) {
        const concentration = chemistry[this.chemicalName];
        if (concentration === undefined || concentration < this.threshold || dt <= 0) {
            return { output: 0, consumed: 0 };
        }

        // Uptake scales with dt and cannot exceed what is in the pool. Clamping
        // only the consumption and not the output let a receptor with an uptake
        // rate of 5 against a pool of 1 deliver 5 while removing 1 — matter
        // from nothing, and a reward that scaled with the rate not the supply.
        let uptake = concentration * this.uptakeRate * dt;
        if (uptake > concentration) uptake = concentration;

        let output = uptake;
        if (this.outputNormalizationMin !== 0 || this.outputNormalizationMax !== 0) {
            let normalized = 0;
            if (concentration >= this.outputNormalizationMax) {
                normalized = 1;
            } else if (concentration > this.outputNormalizationMin) {
                normalized = (concentration - this.outputNormalizationMin) /
                    (this.outputNormalizationMax - this.outputNormalizationMin);
            }

            // Whether the normalized value is dt-scaled depends on what
            // consumes it. A modulator *accumulates* what it is given and
            // decays on its own, so it wants a rate. A neuron's externalInput
            // is consumed and zeroed every compute, so it wants a level — and
            // dt-scaling there caps the signal at dt itself, so at dt 0.1 a
            // fully saturated receptor delivered 0.1 to a neuron whose peers
            // all run 0..1.
            output = this.targetType === TARGET_MODULATOR ? normalized * dt : normalized;
        }

        if (this.receptorType === INHIBITORY) output = -output;

        return { output, consumed: uptake };
    }
}
