import type { ComponentProps } from "react";
import { Link, Text } from "@react-pdf/renderer";

type TextStyle = Exclude<ComponentProps<typeof Text>, { x: unknown }>["style"];

import { BUY_ME_A_COFFEE_URL, SHARE_URL } from "@/lib/site";

const COLOR = "#888888";

/**
 * The small grey line under an edition's masthead (and on the digest cover):
 * the Buy Me a Coffee ask, then a word-of-mouth nudge whose link carries
 * ?ref=edition-share so sign-ups from it show up in the signup report.
 * One Text block, so each caller's margins and alignment work as before.
 */
export function SupportLine({ style }: { style: TextStyle }) {
  return (
    <Text style={style}>
      <Link src={BUY_ME_A_COFFEE_URL} style={{ color: COLOR }}>
        Enjoy this with your coffee? Consider buying the creator one, it helps cover the running costs.
      </Link>
      {"\n"}
      <Link src={SHARE_URL} style={{ color: COLOR }}>
        Know someone with a Kindle or e-reader? Pass it on: dailyscribe.ca
      </Link>
    </Text>
  );
}
