param([ValidateSet("volume-up", "volume-down", "mute")][string]$Operation, [string]$Levels)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator {}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnum {
 void EnumAudioEndpoints(int flow, int mask, out IntPtr collection);
 void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
 void GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDevice {
 void Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
 void OpenPropertyStore(int access, out IntPtr store);
 void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IVolume {
 void RegisterControlChangeNotify(IntPtr p); void UnregisterControlChangeNotify(IntPtr p);
 void GetChannelCount(out uint n); void SetMasterVolumeLevel(float v, ref Guid context);
 void SetMasterVolumeLevelScalar(float v, ref Guid context); void GetMasterVolumeLevel(out float v);
 void GetMasterVolumeLevelScalar(out float v);
 void SetChannelVolumeLevel(uint channel, float level, ref Guid context);
 void SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
 void GetChannelVolumeLevel(uint channel, out float level);
 void GetChannelVolumeLevelScalar(uint channel, out float level);
 void SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid context);
 void GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
}
public static class EasyVolume {
 public static string Run(string operation, string levels) {
  IEnum e = (IEnum)new Enumerator(); IDevice d;
  e.GetDefaultAudioEndpoint(0, 1, out d);
  Guid iid = typeof(IVolume).GUID; object obj; d.Activate(ref iid, 23, IntPtr.Zero, out obj);
  IVolume v = (IVolume)obj; Guid context = Guid.Empty;
  float current; bool muted;
  v.GetMasterVolumeLevelScalar(out current); v.GetMute(out muted);
  float before = current; bool wasMuted = muted; float target = current;
  if (operation == "mute") v.SetMute(!muted, ref context);
  else {
   target = operation == "volume-up" ? 1f : 0f;
   foreach (string level in levels.Split(',')) {
    float candidate = int.Parse(level, System.Globalization.CultureInfo.InvariantCulture) / 100f;
    if (operation == "volume-up" && candidate > current + .0002f) { target = candidate; break; }
    if (operation == "volume-down" && candidate < current - .0002f) target = candidate;
   }
   v.SetMasterVolumeLevelScalar(target, ref context);
   if (operation == "volume-up" && muted) v.SetMute(false, ref context);
  }
  v.GetMasterVolumeLevelScalar(out current); v.GetMute(out muted);
  if ((operation == "mute" && muted == wasMuted) ||
      (operation == "volume-up" && wasMuted && muted) ||
      (operation != "mute" && Math.Abs(target - before) >= .005f && Math.Abs(current - before) < .002f))
   throw new InvalidOperationException("Audio output did not accept the requested change");
  return "{\"volume\":" + current.ToString("R", System.Globalization.CultureInfo.InvariantCulture) + ",\"muted\":" + (muted ? "true" : "false") + "}";
 }
}
'@
[EasyVolume]::Run($Operation, $Levels)
