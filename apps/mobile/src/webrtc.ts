// The only place that imports the native library, so tests can replace it with the browser's WebRTC.
export { mediaDevices, MediaStream, MediaStreamTrack, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription, RTCView } from "react-native-webrtc";
