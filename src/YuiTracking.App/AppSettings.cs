using System.Text.Json;
using System.Text.Json.Nodes;

namespace YuiTracking;

internal static class AppSettings
{
    public record RecognitionSelection(string Delegate, string? AdapterId = null, string? AdapterName = null, int? AdapterOrdinal = null);
    public static RecognitionSelection RecognitionDevice => Read()["recognitionDevice"]?.Deserialize<RecognitionSelection>() ?? new("CPU");
    public static void SaveRecognitionDevice(RecognitionSelection selection)
    {
        if (selection.Delegate is not ("CPU" or "GPU")) throw new ArgumentException("Invalid recognition device.");
        var settings = Read(); settings["recognitionDevice"] = JsonSerializer.SerializeToNode(selection); Save(settings);
    }
    public static string FilePath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YuiTracking", "settings.json");

    private static JsonObject Read() => File.Exists(FilePath)
        ? JsonNode.Parse(File.ReadAllText(FilePath)) as JsonObject ?? throw new InvalidDataException("設定ファイルはJSONオブジェクトで指定してください。")
        : new JsonObject();

    public static IReadOnlyList<string> DisabledSliders => Read()["disabledSliders"]?.Deserialize<List<string>>() ?? new List<string>();
    public static void SaveDisabledSliders(IEnumerable<string> keys)
    {
        var settings = Read(); settings["disabledSliders"] = JsonSerializer.SerializeToNode(keys.ToList()); Save(settings);
    }
    public static bool HandTrackingEnabled => Read()["handTracking"]?.GetValue<bool>() ?? true;
    public static void SaveHandTracking(bool enabled)
    {
        var settings = Read(); settings["handTracking"] = enabled; Save(settings);
    }
    public static bool PerfectSyncEnabled => Read()["perfectSync"]?.GetValue<bool>() ?? true;
    public static void SavePerfectSync(bool enabled)
    {
        var settings = Read(); settings["perfectSync"] = enabled; Save(settings);
    }
    public static IReadOnlyDictionary<string, string>? EmotionKeyTexts => Read()["emotionKeys"]?.Deserialize<Dictionary<string, string>>();
    public static void SaveEmotionKeys(IReadOnlyDictionary<string, string> keys)
    {
        var settings = Read(); settings["emotionKeys"] = JsonSerializer.SerializeToNode(keys); Save(settings);
    }
    public static IReadOnlyList<MotionPreset> MotionPresets => Read()["motionPresets"]?.Deserialize<List<MotionPreset>>() ?? new List<MotionPreset>();
    public static void SaveMotionPresets(IReadOnlyList<MotionPreset> presets)
    {
        var settings = Read(); settings["motionPresets"] = JsonSerializer.SerializeToNode(presets); Save(settings);
    }
    public static IReadOnlyList<string> VrmHistory => Read()["vrmHistory"]?.Deserialize<List<string>>() ?? new List<string>();
    public static void AddVrmToHistory(string path) => SaveVrmHistory(YuiTracking.VrmHistory.WithUsed(VrmHistory, path));
    public static void RemoveVrmFromHistory(string path)
    {
        SaveVrmHistory(YuiTracking.VrmHistory.Without(VrmHistory, path));
        File.Delete(VrmThumbnailPath(path));
    }
    private static void SaveVrmHistory(IReadOnlyList<string> history)
    {
        var settings = Read(); settings["vrmHistory"] = JsonSerializer.SerializeToNode(history); Save(settings);
    }
    public static string VrmThumbnailPath(string path) => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YuiTracking", "VrmThumbnails", YuiTracking.VrmHistory.ThumbnailFileName(path));
    public static string? DefaultVrmPath => Read()["defaultVrmPath"]?.GetValue<string>();
    public static string? DefaultSample => Read()["defaultSample"]?.GetValue<string>();
    public static void SaveDefaultSample(string sample)
    {
        if (sample is not ("Y" or "Z" or "robot")) throw new ArgumentException("Unknown sample.", nameof(sample));
        var settings = Read(); settings["defaultSample"] = sample; Save(settings);
    }
    public static double SpringStrength
    {
        get { var value = Read()["springStrength"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, .3, 5) : 1; }
    }
    public static double ChestSpringStrength
    {
        get { var value = Read()["chestSpringStrength"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, .3, 20) : 1; }
    }
    public static void SaveSpringStrength(double value, double chestValue)
    {
        if (!double.IsFinite(value) || !double.IsFinite(chestValue)) return;
        var settings = Read(); settings["springStrength"] = Math.Clamp(value, .3, 5); settings["chestSpringStrength"] = Math.Clamp(chestValue, .3, 20); Save(settings);
    }
    /// <summary>The link to VSLOTS: the key reads only whether a hit is running, and the avatar is a file on this PC.</summary>
    public record VslotsSettings(bool Enabled = true, string? Key = null, string? Name = null, string? HitVrmPath = null);
    public static VslotsSettings Vslots => Read()["vslots"]?.Deserialize<VslotsSettings>() ?? new();
    public static void SaveVslots(VslotsSettings value)
    {
        var settings = Read(); settings["vslots"] = JsonSerializer.SerializeToNode(value); Save(settings);
    }
    public static bool VirtualCameraEnabled => Read()["virtualCameraEnabled"]?.GetValue<bool>() ?? false;
    public static void SaveVirtualCameraEnabled(bool enabled)
    {
        var settings = Read(); settings["virtualCameraEnabled"] = enabled; Save(settings);
    }
    public static double BodyStrength
    {
        get { var value = Read()["bodyStrength"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, 0, 20) : 1; }
    }
    public static double ForwardLeanStrength => ReadLeanStrength("forwardLeanStrength");
    public static double SideTiltStrength
    {
        get { var value = Read()["sideTiltStrength"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, 0, 5) : 1; }
    }
    public static double BackwardLeanStrength => ReadLeanStrength("backwardLeanStrength");
    private static double ReadLeanStrength(string key)
    {
        var value = Read()[key]?.GetValue<double>() ?? 1;
        return double.IsFinite(value) ? Math.Clamp(value, 0, 3) : 1;
    }
    public static string GazeMode => Read()["gazeMode"]?.GetValue<string>() is string mode && mode is "tracking" or "camera" or "fixed" ? mode : "tracking";
    public static double FarZoomStrength
    {
        get { var value = Read()["farZoomStrength"]?.GetValue<double>() ?? 0; return double.IsFinite(value) ? Math.Clamp(value, 0, 5) : 0; }
    }
    public static double NearZoomStrength
    {
        get { var value = Read()["nearZoomStrength"]?.GetValue<double>() ?? 0; return double.IsFinite(value) ? Math.Clamp(value, 0, 20) : 0; }
    }
    public static double ZoomCenterX => ReadZoomCenter("zoomCenterX");
    public static double ZoomCenterY => ReadZoomCenter("zoomCenterY");
    private static double ReadZoomCenter(string key)
    {
        var value = Read()[key]?.GetValue<double>() ?? 0;
        return double.IsFinite(value) ? Math.Clamp(value, -100, 100) : 0;
    }
    public static double GazeStrength => ReadLeanStrength("gazeStrength");
    public static double GazeRange
    {
        get { var value = Read()["gazeRange"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, 1, 5) : 1; }
    }
    public static double FaceSensitivity
    {
        get { var value = Read()["sensitivity"]?.GetValue<double>() ?? 1; return double.IsFinite(value) ? Math.Clamp(value, .3, 5) : 1; }
    }
    public static double MouthOpenStrength
    {
        get
        {
            var settings = Read(); var value = settings["mouthOpenStrength"]?.GetValue<double>() ?? (settings["mouthSensitivity"] == null ? 1.8 : 1);
            if (!double.IsFinite(value)) value = 1.8;
            return settings["mouthSensitivity"] == null ? 1 + Math.Max(0, Math.Clamp(value, .5, 3) - 1.8) / 1.2 : Math.Clamp(value, .5, 3);
        }
    }
    public static double MouthSensitivity
    {
        get { var settings = Read(); var value = settings["mouthSensitivity"]?.GetValue<double>() ?? settings["mouthOpenStrength"]?.GetValue<double>() ?? 1.8; return double.IsFinite(value) ? Math.Clamp(value, .5, 3) : 1.8; }
    }
    public static void SaveMotionSettings(double opening, double sensitivity, double faceSensitivity, double bodyStrength, double forwardLeanStrength, double backwardLeanStrength, double sideTiltStrength, string gazeMode, double gazeStrength, double gazeRange, double nearZoomStrength, double farZoomStrength, double zoomCenterX, double zoomCenterY)
    {
        if (!double.IsFinite(opening) || !double.IsFinite(sensitivity) || !double.IsFinite(faceSensitivity) || !double.IsFinite(bodyStrength) || !double.IsFinite(forwardLeanStrength) || !double.IsFinite(backwardLeanStrength) || !double.IsFinite(sideTiltStrength)) return;
        if (!double.IsFinite(zoomCenterX) || !double.IsFinite(zoomCenterY) || !double.IsFinite(farZoomStrength) || !double.IsFinite(nearZoomStrength) || !double.IsFinite(gazeRange) || !double.IsFinite(gazeStrength) || gazeMode is not ("tracking" or "camera" or "fixed")) return;
        var settings = Read(); settings["zoomCenterX"] = Math.Clamp(zoomCenterX, -100, 100); settings["zoomCenterY"] = Math.Clamp(zoomCenterY, -100, 100); settings["farZoomStrength"] = Math.Clamp(farZoomStrength, 0, 5); settings["nearZoomStrength"] = Math.Clamp(nearZoomStrength, 0, 20); settings["gazeRange"] = Math.Clamp(gazeRange, 1, 5); settings["gazeMode"] = gazeMode; settings["gazeStrength"] = Math.Clamp(gazeStrength, 0, 3); settings["mouthOpenStrength"] = Math.Clamp(opening, .5, 3); settings["mouthSensitivity"] = Math.Clamp(sensitivity, .5, 3); settings["sensitivity"] = Math.Clamp(faceSensitivity, .3, 5); settings["bodyStrength"] = Math.Clamp(bodyStrength, 0, 20); settings["forwardLeanStrength"] = Math.Clamp(forwardLeanStrength, 0, 3); settings["backwardLeanStrength"] = Math.Clamp(backwardLeanStrength, 0, 3); settings["sideTiltStrength"] = Math.Clamp(sideTiltStrength, 0, 5); Save(settings);
    }
    public record Framing(double Zoom, double X, double Y, double Z, double? TargetX = null, double? TargetY = null, double? TargetZ = null);
    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    public static Framing? SavedFraming => Read()["framing"]?.Deserialize<Framing>(JsonOptions);
    public static void SaveFraming(Framing framing)
    {
        var settings = Read();
        settings["framing"] = JsonSerializer.SerializeToNode(framing, JsonOptions);
        Save(settings);
    }

    public static void SaveDefaultVrm(string path)
    {
        var settings = Read();
        settings["defaultVrmPath"] = Path.GetFullPath(path);
        settings.Remove("defaultSample");
        Save(settings);
    }
    private static void Save(JsonObject settings)
    {
        settings.Remove("lightweightMode");
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
        var temporary = FilePath + ".tmp";
        File.WriteAllText(temporary, settings.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        File.Move(temporary, FilePath, true);
    }
}
