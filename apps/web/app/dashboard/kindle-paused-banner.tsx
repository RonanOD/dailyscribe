/** Mirrors isKindleAddress in @dailyscribe/core, which can't be bundled for the browser. */
const KINDLE_ADDRESS = /@(free\.)?kindle\.com\s*$/i;

/** Told to anyone whose saved delivery address is a Kindle while those sends are paused. */
export function KindlePausedBanner({
  savedEmail,
  onDeliveryTab,
  openDeliveryTab,
}: {
  savedEmail: string;
  onDeliveryTab: boolean;
  openDeliveryTab: () => void;
}) {
  if (!KINDLE_ADDRESS.test(savedEmail)) return null;
  return (
    <div className="alert" role="alert">
      <strong>Kindle deliveries are paused.</strong> Amazon has suspended Daily Scribe from Send to Kindle, so
      editions aren&apos;t reaching any Kindle right now. Your settings are safe. To keep getting your editions,
      connect Google Drive or change your delivery email to your normal inbox,{" "}
      {onDeliveryTab ? (
        "both below"
      ) : (
        <>
          both on the{" "}
          <button type="button" className="alert-link" onClick={openDeliveryTab}>
            Delivery tab
          </button>
        </>
      )}.
    </div>
  );
}
