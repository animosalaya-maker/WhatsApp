import { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } from "@react-native-google-signin/google-signin";
import { ApiError } from "./api";
import { GOOGLE_CLIENT_ID } from "./config";

let configured = false;

/** Opens the Google account picker. Returns null when the user closes it. */
export async function requestGoogleToken(): Promise<string | null> {
  if (!configured) { GoogleSignin.configure({ webClientId: GOOGLE_CLIENT_ID }); configured = true; }
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Forget the previous choice, so another account can be picked after signing out.
    await GoogleSignin.signOut().catch(() => undefined);
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return null;
    if (!response.data.idToken) throw new ApiError("تعذّر الدخول عبر Google.", 0);
    return response.data.idToken;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS) return null;
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new ApiError("خدمات Google Play غير متوفرة على هذا الجهاز.", 0);
    }
    throw new ApiError("تعذّر الدخول عبر Google. حاول مجدداً.", 0);
  }
}
