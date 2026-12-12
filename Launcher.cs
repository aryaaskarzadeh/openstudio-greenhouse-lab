// Greenhouse Lab launcher. Small, dependency-free (.NET Framework 4, built with csc.exe by tools/releases/build_release.py).
// 1. starts runtime\pythonw.exe app.py --no-browser --port 0 --ready-file <file>; the app binds a free port on 127.0.0.1
// 2. waits for the ready file (20 s), then opens Microsoft Edge in app mode (the default browser if Edge is missing)
// 3. when the window closes, asks the app to stop (POST /api/shutdown with the session token); kills it if it does not
// A named mutex keeps one instance: a second start only opens another window on the running app.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

class Launcher {
 const string Title = "Greenhouse Lab";
 static string root, data, ready, profile;
 static bool openFailed;

 [STAThread] static int Main(string[] args){
  root = AppDomain.CurrentDomain.BaseDirectory;
  data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GreenhouseLab");
  ready = Path.Combine(data, "ready.json");
  profile = Path.Combine(data, "window");
  try { Directory.CreateDirectory(data); } catch (Exception e) { return Fail("Cannot create " + data + ": " + e.Message); }
  bool first;
  using (Mutex mutex = new Mutex(true, @"Local\GreenhouseLab.SingleInstance", out first)) {
   if (!first) return Attach();
   try { return Run(); } finally { mutex.ReleaseMutex(); }
  }
 }

 static int Fail(string message){ MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error); return 1; }

 static int Run(){
  string python = Path.Combine(root, "runtime", "pythonw.exe");
  string app = Path.Combine(root, "app.py");
  if (!File.Exists(python) || !File.Exists(app))
   return Fail("Extract the complete Windows ZIP first. The runtime folder and app.py must stay beside this program.");
  try { File.Delete(ready); } catch (IOException) { }
  ProcessStartInfo psi = new ProcessStartInfo(python, "\"" + app + "\" --no-browser --port 0 --ready-file \"" + ready + "\"");
  psi.WorkingDirectory = root; psi.UseShellExecute = false; psi.CreateNoWindow = true;
  psi.EnvironmentVariables["GREENHOUSE_LAB_EXE"] = Process.GetCurrentProcess().MainModule.FileName;
  Process py;
  try { py = Process.Start(psi); } catch (Exception e) { return Fail("Could not start the application: " + e.Message); }

  string json = WaitForReady(py);
  if (json == null) {
   try { if (!py.HasExited) py.Kill(); } catch (Exception) { }
   return Fail("Greenhouse Lab did not start within 20 seconds.\nIf your antivirus blocked runtime\\pythonw.exe, allow it and try again.\nDetails: " + Path.Combine(data, "error.log"));
  }
  string url, token, port; int pid;
  // The file is trusted only when its address, port, token and process id are well formed and the process is ours.
  if (!ParseReady(json, out url, out token, out port, out pid) || pid != py.Id || !OwnPython(pid)) {
   try { py.Kill(); } catch (Exception) { }
   return Fail("The application returned an unreadable or untrusted start file.");
  }

  Process window = OpenWindow(url);
  if (openFailed) { try { py.Kill(); } catch (Exception) { } return 1; }
  DateTime opened = DateTime.UtcNow;
  bool viaProfile = false; // true when Edge handed our window to a browser process that was already running
  // Wait until the window is closed, or the app stops by itself (Close app button).
  while (true) {
   if (py.HasExited) { CloseWindows(); break; }
   if (window == null) { py.WaitForExit(); break; } // default browser: there is no window process to watch
   if (!viaProfile) {
    if (!window.WaitForExit(500)) continue;
    if ((DateTime.UtcNow - opened).TotalSeconds >= 4) break;
    viaProfile = true;
   }
   Thread.Sleep(500);
   if (!ProfileWindowAlive()) break;
  }
  Shutdown(port, token);
  if (!py.WaitForExit(6000)) { try { py.Kill(); } catch (Exception) { } }
  try { File.Delete(ready); } catch (IOException) { }
  return 0;
 }

 // A second start: open one more window on the running app.
 static int Attach(){
  string json = null;
  for (int i = 0; i < 80 && json == null; i++) { json = ReadReady(); if (json == null) Thread.Sleep(250); }
  string url, token, port; int pid;
  if (json == null || !ParseReady(json, out url, out token, out port, out pid) || !OwnPython(pid) || !Alive(port))
   return Fail("Greenhouse Lab is already starting or is not responding. Close it from the Task Manager and start it again.");
  // The first window used up the nonce in the file; ask the running app for a fresh one.
  string fresh = SessionLink(port, token);
  if (fresh == null) return Fail("Greenhouse Lab did not give a new window link. Close it from the Task Manager and start it again.");
  OpenWindow(fresh);
  return 0;
 }

 static readonly Regex UrlRx = new Regex(@"^http://127\.0\.0\.1:(\d{1,5})/\?n=[A-Za-z0-9_-]{20,}$", RegexOptions.CultureInvariant);
 static readonly Regex TokenRx = new Regex(@"^[A-Za-z0-9_-]{20,}$", RegexOptions.CultureInvariant);

 static bool ValidUrl(string url, string port){
  if (url == null || url.Length > 200) return false;
  Match m = UrlRx.Match(url);
  return m.Success && (port == null || m.Groups[1].Value == port);
 }

 static bool ParseReady(string json, out string url, out string token, out string port, out int pid){
  url = Field(json, "url"); token = Field(json, "token"); port = Field(json, "port"); pid = 0;
  int p;
  return url != null && token != null && port != null && TokenRx.IsMatch(token) && int.TryParse(port, out p) && p > 0 && p < 65536
   && ValidUrl(url, port) && int.TryParse(Field(json, "pid"), out pid) && pid > 0;
 }

 // The process must be the bundle's own runtime\pythonw.exe, so a planted file cannot point us at something else.
 static bool OwnPython(int pid){
  try {
   using (Process p = Process.GetProcessById(pid)) {
    if (p.HasExited) return false;
    string expected = Path.GetFullPath(Path.Combine(root, "runtime", "pythonw.exe"));
    return string.Equals(Path.GetFullPath(p.MainModule.FileName), expected, StringComparison.OrdinalIgnoreCase);
   }
  } catch (Exception) { return false; }
 }

 static string SessionLink(string port, string token){
  try {
   HttpWebRequest r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/session-link");
   r.Method = "POST"; r.Timeout = 5000; r.Proxy = null; r.ContentType = "application/json";
   r.Headers["X-GL-Token"] = token;
   byte[] body = Encoding.UTF8.GetBytes("{}");
   r.ContentLength = body.Length;
   using (Stream s = r.GetRequestStream()) s.Write(body, 0, body.Length);
   using (WebResponse resp = r.GetResponse())
   using (StreamReader reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8)) {
    string url = Field(reader.ReadToEnd(), "url");
    return ValidUrl(url, port) ? url : null;
   }
  } catch (Exception) { return null; }
 }

 static string ReadReady(){
  try { return File.Exists(ready) ? File.ReadAllText(ready, Encoding.UTF8) : null; } catch (IOException) { return null; }
 }

 static string WaitForReady(Process py){
  for (int i = 0; i < 80; i++) { // 20 s
   string json = ReadReady();
   if (json != null && json.Contains("\"url\"")) return json;
   if (py.HasExited) return null;
   Thread.Sleep(250);
  }
  return null;
 }

 static string Field(string json, string name){
  Match m = Regex.Match(json, "\"" + name + "\"\\s*:\\s*(\"([^\"]*)\"|(\\d+))");
  return m.Success ? (m.Groups[2].Success ? m.Groups[2].Value : m.Groups[3].Value) : null;
 }

 static bool Alive(string port){
  int p; if (!int.TryParse(port, out p)) return false;
  try { using (System.Net.Sockets.TcpClient c = new System.Net.Sockets.TcpClient()) { c.Connect("127.0.0.1", p); return true; } } catch (Exception) { return false; }
 }

 static string FindEdge(){
  foreach (RegistryKey hive in new RegistryKey[] { Registry.LocalMachine, Registry.CurrentUser }) {
   try {
    using (RegistryKey key = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe")) {
     string path = key == null ? null : key.GetValue(null) as string;
     if (!string.IsNullOrEmpty(path) && File.Exists(path)) return path;
    }
   } catch (Exception) { }
  }
  foreach (string var in new string[] { "ProgramFiles(x86)", "ProgramFiles" }) {
   string baseDir = Environment.GetEnvironmentVariable(var);
   if (string.IsNullOrEmpty(baseDir)) continue;
   string path = Path.Combine(baseDir, @"Microsoft\Edge\Application\msedge.exe");
   if (File.Exists(path)) return path;
  }
  return null;
 }

 // Edge in app mode with its own profile folder; the default browser when Edge is missing.
 static Process OpenWindow(string url){
  if (!ValidUrl(url, null)) { openFailed = true; Fail("Refusing to open an address that is not the local app."); return null; }
  string edge = FindEdge();
  try {
   if (edge != null) {
    Directory.CreateDirectory(profile);
    ProcessStartInfo psi = new ProcessStartInfo(edge, "--app=\"" + url + "\" --user-data-dir=\"" + profile + "\" --no-first-run --window-size=1280,860");
    psi.UseShellExecute = false;
    return Process.Start(psi);
   }
   Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); // url matched the strict loopback pattern above
  } catch (Exception e) { openFailed = true; Fail("Could not open the window: " + e.Message); }
  return null;
 }

 // Browser processes of our window profile (the main one has no --type=). Used when Edge handed the window to a running process.
 // True only for the exact argument --user-data-dir=<our profile> (quoted or not), not for a longer path that merely contains it.
 static bool CommandUsesProfile(string cmd){
  string key = "--user-data-dir=";
  int i = cmd.IndexOf(key, StringComparison.OrdinalIgnoreCase);
  while (i >= 0) {
   string rest = cmd.Substring(i + key.Length);
   bool quoted = rest.StartsWith("\"");
   if (quoted) rest = rest.Substring(1);
   if (rest.StartsWith(profile, StringComparison.OrdinalIgnoreCase)) {
    string after = rest.Substring(profile.Length);
    if (after.Length == 0 || (quoted ? after[0] == '"' : (after[0] == ' ' || after[0] == '	'))) return true;
   }
   i = cmd.IndexOf(key, i + key.Length, StringComparison.OrdinalIgnoreCase);
  }
  return false;
 }

 static List<Process> ProfileProcesses(){
  List<Process> found = new List<Process>();
  try {
   using (ManagementObjectSearcher q = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'msedge.exe'"))
   foreach (ManagementObject o in q.Get()) {
    string cmd = o["CommandLine"] as string;
    if (cmd == null || !CommandUsesProfile(cmd)) continue;
    try { found.Add(Process.GetProcessById(Convert.ToInt32(o["ProcessId"]))); } catch (Exception) { }
   }
  } catch (Exception) { }
  return found;
 }

 static bool ProfileWindowAlive(){
  try {
   using (ManagementObjectSearcher q = new ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE Name = 'msedge.exe'"))
   foreach (ManagementObject o in q.Get()) {
    string cmd = o["CommandLine"] as string;
    if (cmd != null && CommandUsesProfile(cmd) && cmd.IndexOf("--type=", StringComparison.Ordinal) < 0) return true;
   }
   return false;
  } catch (Exception) { return true; } // cannot tell: keep running rather than stop under the user's feet
 }

 static void CloseWindows(){
  foreach (Process p in ProfileProcesses()) { try { p.Kill(); } catch (Exception) { } }
 }

 static void Shutdown(string port, string token){
  try {
   HttpWebRequest r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/shutdown");
   r.Method = "POST"; r.Timeout = 5000; r.Proxy = null; r.ContentType = "application/json";
   r.Headers["X-GL-Token"] = token;
   byte[] body = Encoding.UTF8.GetBytes("{\"force\": true}");
   r.ContentLength = body.Length;
   using (Stream s = r.GetRequestStream()) s.Write(body, 0, body.Length);
   using (r.GetResponse()) { }
  } catch (Exception) { }
 }
}
