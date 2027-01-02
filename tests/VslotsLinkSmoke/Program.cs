using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using YuiTracking;

// A small local stand-in for VSLOTS. No request leaves this PC.
static void Check(bool ok, string what) { if (!ok) throw new Exception("FAILED: " + what); Console.WriteLine("ok  " + what); }
static bool Throws(Action action) { try { action(); return false; } catch (ArgumentException) { return true; } }

Check(VslotsLink.NormalizeCode(" abcd-2345 ") == "ABCD2345", "a code is accepted in lower case and with a hyphen");
Check(VslotsLink.NormalizeCode("ＡＢＣＤ－２３４５") == "ABCD2345", "full-width characters are accepted");
Check(VslotsLink.NormalizeCode("ABCD-234") == null && VslotsLink.NormalizeCode("ABCD-2345-6789") == null && VslotsLink.NormalizeCode(null) == null, "other lengths are refused");
Check(Throws(() => VslotsLink.CheckAddress("http://game.vslots.moe/")) && VslotsLink.CheckAddress("http://127.0.0.1:1/").Port == 1, "the key never travels unencrypted");

var listener = new TcpListener(IPAddress.Loopback, 0); listener.Start();
var address = $"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}/";
var streams = new ConcurrentQueue<TcpClient>(); var requests = new ConcurrentQueue<string>();
var mode = "ok";
_ = Task.Run(async () =>
{
    while (true)
    {
        var peer = await listener.AcceptTcpClientAsync();
        _ = Task.Run(async () =>
        {
            var stream = peer.GetStream(); var buffer = new byte[4096]; var text = "";
            while (!text.Contains("\r\n\r\n")) { var read = await stream.ReadAsync(buffer); if (read == 0) return; text += Encoding.UTF8.GetString(buffer, 0, read); }
            requests.Enqueue(text);
            async Task Answer(string status, string body) { var bytes = Encoding.UTF8.GetBytes(body); await stream.WriteAsync(Encoding.UTF8.GetBytes($"HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n")); await stream.WriteAsync(bytes); peer.Close(); }
            if (text.StartsWith("POST /link/pair")) { if (mode == "html") await Answer("502 Bad Gateway", "<html>"); else if (mode == "bad") await Answer("400 Bad Request", "{\"error\":\"コードがちがいます\"}"); else await Answer("200 OK", "{\"key\":\"k1\",\"name\":\"てすと\"}"); }
            else if (text.StartsWith("POST /link/unlink")) await Answer("200 OK", "{}");
            else if (mode == "down") peer.Close();
            else if (mode == "revoked") await Answer("401 Unauthorized", "{}");
            else { await stream.WriteAsync(Encoding.UTF8.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")); streams.Enqueue(peer); }
        });
    }
});
var states = new ConcurrentQueue<VslotsLink.State>();
VslotsLink.State Last() => states.Last();
async Task Until(Func<bool> done, string what) { for (var i = 0; i < 200; i++) { if (done()) { Check(true, what); return; } await Task.Delay(20); } Check(false, what + " / last: " + (states.IsEmpty ? "-" : Last())); }
async Task<TcpClient> Stream() { TcpClient? s; for (var i = 0; ; i++) { if (streams.TryDequeue(out s)) return s; if (i > 300) throw new Exception("no connection"); await Task.Delay(20); } }
static Task Say(TcpClient to, string line) => to.GetStream().WriteAsync(Encoding.UTF8.GetBytes(line)).AsTask();
static string Data(bool on, bool hit) => $"data: {{\"name\":\"てすと\",\"on\":{(on ? "true" : "false")},\"hit\":{(hit ? "true" : "false")}}}\n\n";

using var link = new VslotsLink(states.Enqueue, address, TimeSpan.FromMilliseconds(900), TimeSpan.FromMilliseconds(400), TimeSpan.FromMilliseconds(50));
var pairing = await link.PairAsync("ABCD2345");
Check(pairing is { Key: "k1", Name: "てすと" }, "a code becomes a key");
foreach (var (kind, expected) in new[] { ("bad", "コードがちがいます"), ("html", "VSLOTSから返事がありません") })
{
    mode = kind; var message = "";
    try { await link.PairAsync("ABCD2345"); } catch (InvalidOperationException ex) { message = ex.Message; }
    Check(message.StartsWith(expected), "a clear message when pairing fails: " + kind);
}
mode = "ok"; link.Start("k1");
var first = await Stream(); Check(requests.Last().Contains("Authorization: Bearer k1"), "the key is sent in the header, not in the address");
await Say(first, Data(true, false)); await Until(() => Last() is { Connection: VslotsLink.Connection.Connected, InHall: true, Hit: false, Name: "てすと" }, "connected");
// The pieces of one line may arrive separately.
var hit = Data(true, true); await Say(first, hit[..20]); await Task.Delay(60); await Say(first, hit[20..]); await Until(() => Last().Hit, "a hit arrives");
for (var i = 0; i < 4; i++) { await Task.Delay(350); await Say(first, ": \n\n"); }
Check(Last() is { Connection: VslotsLink.Connection.Connected, Hit: true }, "the sign of life keeps the connection");

states.Clear(); first.Close();
var second = await Stream(); await Say(second, Data(true, true)); await Until(() => Last() is { Connection: VslotsLink.Connection.Connected, Hit: true }, "a short dropout reconnects");
await Task.Delay(600); Check(states.All(s => s.Hit), "and never leaves the hit");
mode = "down"; states.Clear(); second.Close();
await Until(() => states.Any(s => s is { Connection: VslotsLink.Connection.Lost, Hit: true }), "a longer dropout first keeps the hit");
await Until(() => Last() is { Connection: VslotsLink.Connection.Lost, Hit: false }, "then returns to normal");
mode = "ok"; var third = await Stream(); await Say(third, Data(true, true)); await Until(() => Last().Hit, "and the hit comes back with the connection");
var silent = Stream(); await Until(() => Last().Connection == VslotsLink.Connection.Lost, "a silent line counts as broken"); var fourth = await silent; await Say(fourth, Data(false, false)); await Until(() => Last() is { Connection: VslotsLink.Connection.Connected, InHall: false }, "left the hall");
await Say(fourth, "data: {broken\n\n"); var fifth = await Stream(); await Say(fifth, Data(true, false)); await Until(() => Last() is { Connection: VslotsLink.Connection.Connected, InHall: true }, "a broken message reconnects");
mode = "revoked"; fifth.Close(); await Until(() => Last().Connection == VslotsLink.Connection.Revoked, "an ended link is reported");
var count = requests.Count; await Task.Delay(400); Check(requests.Count == count, "and is not tried again");
mode = "ok"; link.Start("k1"); var sixth = await Stream(); await Say(sixth, Data(true, true)); await Until(() => Last().Hit, "starts again");
states.Clear(); await link.UnlinkAsync("k1"); await Task.Delay(300); Check(requests.Last().StartsWith("POST /link/unlink") && states.IsEmpty, "after unlinking nothing more is reported");
Console.WriteLine("VSLOTS link: all checks passed");
