import { Alert } from "react-native";
import { api, errorMessage } from "./api";

export function reportUser(waslId: string, token: string, notify: (message: string) => void) {
  const submit = (reason: string) => async () => {
    try { await api("/safety/reports", token, { method: "POST", body: JSON.stringify({ targetWaslId: waslId, reason }) }); notify("تم إرسال البلاغ للمراجعة."); }
    catch (e) { notify(errorMessage(e, "تعذّر إرسال البلاغ")); }
  };
  // Android alerts hold at most three buttons.
  Alert.alert("سبب الإبلاغ", undefined, [
    { text: "رسائل مزعجة", onPress: submit("SPAM") }, { text: "مضايقة", onPress: submit("HARASSMENT") }, { text: "محتوى غير لائق", onPress: submit("INAPPROPRIATE_CONTENT") },
  ], { cancelable: true });
}
