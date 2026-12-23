import { FlexStyle, I18nManager } from "react-native";

// Video tools run from left to right in every language. In a right-to-left app, Android swaps `left` and `right`
// and mirrors rows, and it ignores `direction: "ltr"`, so both are undone here.
const { isRTL, doLeftAndRightSwapInRTL } = I18nManager.getConstants();

/** Distance from the physical left edge of the parent. */
export const fromLeft = (value: number): Pick<FlexStyle, "left" | "right"> => (isRTL && doLeftAndRightSwapInRTL ? { right: value } : { left: value });
export const leftToRight: FlexStyle["flexDirection"] = isRTL ? "row-reverse" : "row";
