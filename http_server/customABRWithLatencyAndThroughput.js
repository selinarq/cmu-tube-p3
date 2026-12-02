var CustomBitrateRule;

/**
 * This function defines your custom rule which is bound
 * to the Player. For the sake of this project, you only 
 * need to implement the logic in getSwitchRequest, although
 * you may find it helpful to define some helper functions. 
 */
function CustomBitrateRule() {
    let factory = dashjs.FactoryMaker;
    let SwitchRequest = factory.getClassFactoryByName('SwitchRequest');
    let context = this.context; // This is the global dash.js context
    let instance;

    // TODO: Initialize BBA-0 parameters here

    /**
     * TODO: You can add some initialization logic here
     * This function is called at the start of the playback. 
     * You may find it helpful to initialize state variables in this 
     * function. 
     */
    function initRule() {}

    /**
     * This is the function that gets invoked when the dash.js player
     * wants to check if a quality switch is required. Your main logic
     * belongs in this function
     * 
     * @param ruleCtx - RulesContext of your ABR algorithm, see writeup
     * for more information/documentation 
     * 
     * @returns SwitchRequest - contains the next representation
     */
    function getSwitchRequest(ruleCtx) {
        const mediaInfo = ruleCtx.getMediaInfo();
        
        // We limit the scope of this project to video streams
        if (mediaInfo?.type !== 'video') {
            return SwitchRequest(context).create();
        }

        // TODO: Implement your ABR rule below.
        // You may find it helpful to reference the write up for  
        // - How to get current and list of available representations(aka chunk qualities)
        // - How to create/initialize a SwitchRequest to signal change in quality
        /**
         * const switchRequest = SwitchRequest ( context ) . create () ;
           switchRequest . representation = targetRep ;
           switchRequest . reason = `my buffer is getting full !`;
           console .log (`[ customABR ] ${ switchRequest . reason }`) ;
           return switchRequest ;
         */
        
        // Return empty switch request if no quality change is needed

        // BBA-0
        /**
         * Below the lower reservoir -> lowest bitrate (Reservoir: 0-5s)
         * In between the lower and upper reservoir -> bitrate ramps up with buffer (Cushion: 5-25s)
         * Above the upper reservoir -> highest bitrate (Upper reservoir: >25s)
         */
        const switchRequest = SwitchRequest(context).create();
        const abrController = ruleCtx.getAbrController();
        // list of available representations for the current media
        // note: sort this list
        const representations = abrController.getPossibleVoRepresentations(mediaInfo);
        if (representations.length === 0) {
            return switchRequest;
        }

        representations.sort((a, b) => a.bandwidth - b.bandwidth);

        const latency = (getLatency(ruleCtx) ?? 0) / 1000; 
        const measuredBuffer = getCurrentBufferLevel(context);
        const bufferLevel = Math.max(0, measuredBuffer - latency);

        const current = ruleCtx.getRepresentation();
        if (bufferLevel < 5) {
            switchRequest.representation = representations[0]; // lowest bitrate
            switchRequest.reason = 'Buffer below lower reservoir, switching to lowest bitrate';
        } else if (bufferLevel < 25) {
            const min = representations[0].bandwidth;
            const delta = representations[representations.length - 1].bandwidth - min;

            const target = min + ((bufferLevel - 5) / 20) * delta;
            const currentIndex = representations.findIndex(rep => rep.id === current?.id);

            // Edge case
            if (currentIndex === -1) {
                switchRequest.representation = current;
            }

            // Scan downwards
            else if (target < current.bandwidth) {
                switchRequest.representation = representations[0];

                for (let i = currentIndex - 1; i >= 0; i--) {
                    if (representations[i].bandwidth < target) {
                        // Edge case
                        if (i === currentIndex - 1) {
                            switchRequest.representation = current;
                            break;
                        }

                        switchRequest.representation = representations[i + 1];
                        switchRequest.reason = 'Switching to lower bitrate';
                        break;
                    }
                }
            } 

            // Scan upwards
            else {
                for (let i = currentIndex + 1; i < representations.length; i++) {
                    if (representations[i].bandwidth > target) {
                        // Edge case
                        if (i === currentIndex + 1) {
                            switchRequest.representation = current;
                            break;
                        }

                        switchRequest.representation = representations[i - 1];
                        switchRequest.reason = 'Switching to higher bitrate';
                        break;
                    }
                }
            }
            
        } else {
            switchRequest.representation = representations[representations.length - 1];
            switchRequest.reason = 'Buffer above highest reservoir, switching to highest bitrate';
        }

        // Throughput cap
        const throughput = getThroughput(ruleCtx, true);
        if (Number.isFinite(throughput) && throughput > 0) {
            const bufferFraction = Math.max(0, Math.min(1, (bufferLevel - 5) / 10));
            const headroom = 0.7 + 0.3 * bufferFraction;

            const segmentSeconds = 2;
            const transferBudget = Math.max(0, segmentSeconds - latency);
            const sustainableBps = throughput * 1000 * headroom * (transferBudget / segmentSeconds);
            const capBps = Math.min(switchRequest.representation.bandwidth, sustainableBps);

            const newRepresentation = representations.findLast(rep => rep.bandwidth <= capBps) ?? representations[0];

            const secondsBeforeArrival = (rep) => measuredBuffer - latency - (rep.bandwidth * 2) / (throughput * 1000);
            const bufferBeforeArrival = secondsBeforeArrival(switchRequest.representation);
            if (newRepresentation.bandwidth < switchRequest.representation.bandwidth) {
                switchRequest.representation = newRepresentation;
                switchRequest.reason = `Capped by throughput at ${newRepresentation.bandwidth}, expected buffer before arrival of ${bufferBeforeArrival}`;
            }
        }

        if (switchRequest.representation.id === current?.id) {
            return SwitchRequest(context).create();
        }

        console.log(`[customABR] ${switchRequest.reason}`);
        return switchRequest;
    }

    /**
     * Some helper function ideas to get you started. The function to get the current
     * buffer level is provided to you as an example of how you could access the metrics
     */
    function getCurrentBufferLevel(context) {
        // Creates factory functions of MetricsModel and DashMetrics
        const MetricsModel = dashjs.FactoryMaker.getSingletonFactoryByName('MetricsModel');
        const DashMetrics = dashjs.FactoryMaker.getSingletonFactoryByName('DashMetrics');

        // Creates instance of metricsModel + dashMetrics using existing context
        const metricsModel = MetricsModel(context).getInstance();
        const dashMetrics = DashMetrics(context).getInstance();
        const metrics = metricsModel.getMetricsFor('video', true);

        var buf = dashMetrics.getCurrentBufferLevel('video', metrics) || -1;
        return buf;
    }

    /**
     * Helper function that returns dash.js's smoothed throughput estimate for video, in kbps.
     * Pass safe = true for the conservative estimate (scaled down by a safety factor).
     * dash.js computes throughput as bytes / download time, excluding latency, so it can read higher than the link rate.
     * @param ruleCtx - RulesContext passed to getSwitchRequest
     * @param safe - use getSafeAverageThroughput instead of getAverageThroughput
     * @returns throughput in kbps, or null before the first segment has downloaded
     */
    function getThroughput(ruleCtx, safe = false) {
        const throughputController = ruleCtx.getThroughputController();
        const kbps = safe
            ? throughputController.getSafeAverageThroughput('video')
            : throughputController.getAverageThroughput('video');
        return (kbps === null || isNaN(kbps)) ? null : kbps;
    }

    /**
     * Returns dash.js's average request latency for video (time from sending
     * a segment request to receiving its first byte), in ms.
     * @param ruleCtx - RulesContext passed to getSwitchRequest
     * @returns latency in ms, or null before the first segment has downloaded
     */
    function getLatency(ruleCtx) {
        const latencyMs = ruleCtx.getThroughputController().getAverageLatency('video');
        return (latencyMs === null || isNaN(latencyMs)) ? null : latencyMs;
    }

    instance = {
        getSwitchRequest: getSwitchRequest
    };

    initRule();
    return instance;
}

CustomBitrateRule.__dashjs_factory_name = 'CustomBitrateRule';
CustomBitrateRule = dashjs.FactoryMaker.getClassFactory(CustomBitrateRule);