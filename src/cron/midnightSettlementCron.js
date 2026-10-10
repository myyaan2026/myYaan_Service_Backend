import { settleAllWallets } from "../models/service_partner/wallet/servicePartnerWalletModel.js";

let midnightTimer = null;
let intervalTimer = null;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const getMsUntilMidnight = () => {
    const now = new Date();
    const nextMidnight = new Date(now);
    nextMidnight.setHours(24, 0, 0, 0); // 00:00:00 of tomorrow
    return nextMidnight.getTime() - now.getTime();
};

/**
 * Initializes the automated midnight settlement scheduler.
 */
export const startMidnightSettlementCron = () => {
    if (midnightTimer || intervalTimer) {
        console.log("[Midnight Settlement Scheduler] Already active.");
        return;
    }

    const msToMidnight = getMsUntilMidnight();
    const nextRunDate = new Date(Date.now() + msToMidnight);
    console.log(`[Midnight Settlement Scheduler] Scheduled to run at ${nextRunDate.toISOString()} (in ~${Math.round(msToMidnight / 60000)} mins).`);

    midnightTimer = setTimeout(async () => {
        try {
            await settleAllWallets();
        } catch (err) {
            console.error("[Midnight Settlement Scheduler] Execution error:", err);
        }

        // Schedule subsequent daily executions
        intervalTimer = setInterval(async () => {
            try {
                await settleAllWallets();
            } catch (err) {
                console.error("[Midnight Settlement Scheduler] Execution error:", err);
            }
        }, MS_PER_DAY);
    }, msToMidnight);

    if (midnightTimer.unref) {
        midnightTimer.unref();
    }
};

/**
 * Stops the automated midnight scheduler.
 */
export const stopMidnightSettlementCron = () => {
    if (midnightTimer) {
        clearTimeout(midnightTimer);
        midnightTimer = null;
    }
    if (intervalTimer) {
        clearInterval(intervalTimer);
        intervalTimer = null;
    }
    console.log("[Midnight Settlement Scheduler] Stopped.");
};

export const runMidnightSettlementNow = async () => {
    return settleAllWallets();
};
