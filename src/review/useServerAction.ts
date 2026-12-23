import { useEffect, useRef, useState } from "react";

/** Runs something that asks the server, and says whether it is still going and whether it failed. */
export function useServerAction() {
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        setFailed(false);
        let succeeded = false;
        try {
            await action();
            succeeded = true;
        } catch (error) {
            console.log(`A comment could not be changed: ${error}`);
        }
        if (mounted.current) {
            setFailed(!succeeded);
            setBusy(false);
        }
    };
    return { busy, failed, run };
}
