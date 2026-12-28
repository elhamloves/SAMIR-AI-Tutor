// One stable id per browser, so a visitor who is not signed in still gets a per-device daily
// allowance instead of being refused. Nothing about the person is stored in it. The function
// rejects a guest request that arrives without it (400 device_required).
const SAMIR_DEVICE_ID = (() => {
    try {
        let d = localStorage.getItem('samir_device_id');
        if (!d) {
            d = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
            localStorage.setItem('samir_device_id', d);
        }
        return d;
    } catch (e) { return 'no-storage'; }
})();

export default SAMIR_DEVICE_ID;
