using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace YuiTracking;

/// <summary>
/// Listens to VSLOTS for one thing: whether the linked player's machine is in a hit.
/// The key is made for this link only; it cannot enter the game or change the account.
/// Nothing about the camera or the avatar is ever sent.
/// </summary>
internal sealed class VslotsLink : IDisposable
{
    public enum Connection { Off, Connecting, Connected, Lost, Revoked }
    public record State(Connection Connection, string Name = "", bool InHall = false, bool Hit = false);
    public record Pairing(string Key, string Name);

    public const string DefaultAddress = "https://game.vslots.moe/";
    private readonly HttpClient client;
    private readonly Action<State> changed;
    private readonly TimeSpan silence, grace, firstRetry;
    private CancellationTokenSource? running;

    /// <param name="silence">The server writes at least every 15 s; a longer silence means the line is dead.</param>
    /// <param name="grace">How long a hit is kept after the line breaks, so a short dropout does not change the avatar twice.</param>
    public VslotsLink(Action<State> changed, string? address = null, TimeSpan? silence = null, TimeSpan? grace = null, TimeSpan? firstRetry = null)
    {
        this.changed = changed;
        this.silence = silence ?? TimeSpan.FromSeconds(40);
        this.grace = grace ?? TimeSpan.FromSeconds(5);
        this.firstRetry = firstRetry ?? TimeSpan.FromSeconds(1);
        client = new HttpClient { BaseAddress = CheckAddress(address ?? DefaultAddress), Timeout = Timeout.InfiniteTimeSpan };
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("YuiTracking", null));
    }

    // The key must not travel unencrypted; plain HTTP is only for a server on this PC.
    internal static Uri CheckAddress(string address)
    {
        var uri = new Uri(address.EndsWith('/') ? address : address + "/");
        if (uri.Scheme != Uri.UriSchemeHttps && !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback)) throw new ArgumentException("VSLOTSのアドレスが不正です。");
        return uri;
    }

    /// <summary>Uppercase letters and digits only, or null when it cannot be a link code.</summary>
    internal static string? NormalizeCode(string? text)
    {
        var code = new string((text ?? "").Normalize(NormalizationForm.FormKC).ToUpperInvariant().Where(char.IsAsciiLetterOrDigit).ToArray());
        return code.Length == 8 ? code : null;
    }

    public async Task<Pairing> PairAsync(string code)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        try
        {
            using var response = await client.PostAsync("link/pair", new StringContent(JsonSerializer.Serialize(new { code }), Encoding.UTF8, "application/json"), timeout.Token);
            JsonElement root;
            try { using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(timeout.Token)); root = document.RootElement.Clone(); }
            catch (JsonException) { throw new InvalidOperationException("VSLOTSから返事がありません。時間をおいてやり直してください。"); }
            if (response.IsSuccessStatusCode) return new(root.GetProperty("key").GetString()!, root.GetProperty("name").GetString() ?? "");
            throw new InvalidOperationException(root.TryGetProperty("error", out var error) ? error.GetString() : "つなげませんでした。");
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
        { throw new InvalidOperationException("VSLOTSにつながりません。インターネット接続を確かめてください。", ex); }
    }

    /// <summary>Best effort: the key is forgotten on this side even when the server cannot be reached.</summary>
    public async Task UnlinkAsync(string key)
    {
        Stop();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            using var request = Request(HttpMethod.Post, "link/unlink", key);
            using var response = await client.SendAsync(request, timeout.Token);
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException) { }
    }

    public void Start(string key)
    {
        Stop();
        running = new CancellationTokenSource();
        _ = RunAsync(key, running.Token);
    }

    public void Stop()
    {
        running?.Cancel(); running?.Dispose(); running = null;
    }

    public void Dispose() { Stop(); client.Dispose(); }

    private static HttpRequestMessage Request(HttpMethod method, string path, string key)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        return request;
    }

    private async Task RunAsync(string key, CancellationToken stop)
    {
        var last = new State(Connection.Connecting);
        var gate = new object();
        var losses = 0;
        void Report(State state)
        {
            lock (gate) { if (stop.IsCancellationRequested) return; last = state; changed(state); }
        }
        // Return to the normal avatar when the line stays broken, even while a new attempt is hanging.
        async Task ExpireHitAsync(int loss)
        {
            try { await Task.Delay(grace, stop); } catch (OperationCanceledException) { return; }
            lock (gate) { if (loss == losses && last.Connection == Connection.Lost) Report(last with { InHall = false, Hit = false }); }
        }
        Report(last);
        var failures = 0;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var waiting = CancellationTokenSource.CreateLinkedTokenSource(stop);
                waiting.CancelAfter(silence);
                using var request = Request(HttpMethod.Get, "link/events", key);
                using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, waiting.Token);
                if (response.StatusCode == HttpStatusCode.Unauthorized) { Report(new(Connection.Revoked)); return; }
                response.EnsureSuccessStatusCode();
                using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(waiting.Token), Encoding.UTF8);
                while (await reader.ReadLineAsync(waiting.Token) is { } line)
                {
                    waiting.CancelAfter(silence);
                    if (!line.StartsWith("data: ", StringComparison.Ordinal)) continue;
                    using var document = JsonDocument.Parse(line.AsMemory(6));
                    var root = document.RootElement;
                    failures = 0;
                    Report(new(Connection.Connected, root.GetProperty("name").GetString() ?? "", root.GetProperty("on").GetBoolean(), root.GetProperty("hit").GetBoolean()));
                }
            }
            catch (Exception) when (stop.IsCancellationRequested) { return; }
            catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or IOException or JsonException or KeyNotFoundException or InvalidOperationException) { }
            if (last.Connection != Connection.Lost)
            {
                var loss = ++losses;
                Report(last with { Connection = Connection.Lost });
                if (last.Hit) _ = ExpireHitAsync(loss);
            }
            // Spread the retries, so that not everyone returns in the same moment after a server update.
            var delay = TimeSpan.FromTicks(Math.Min(firstRetry.Ticks << Math.Min(failures++, 4), TimeSpan.FromSeconds(15).Ticks)) * (0.8 + Random.Shared.NextDouble() * 0.4);
            try { await Task.Delay(delay, stop); } catch (OperationCanceledException) { return; }
        }
    }
}
