using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

namespace VzBotPortable
{
    internal sealed class SubStream : Stream
    {
        private readonly Stream _baseStream;
        private readonly long _start;
        private readonly long _length;
        private long _position;

        public SubStream(Stream baseStream, long start, long length)
        {
            _baseStream = baseStream;
            _start = start;
            _length = length;
            _position = 0;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return _length; } }

        public override long Position
        {
            get { return _position; }
            set
            {
                if (value < 0 || value > _length) throw new IOException("Invalid stream position");
                _position = value;
            }
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            long remaining = _length - _position;
            if (remaining <= 0) return 0;
            if (count > remaining) count = (int)remaining;
            _baseStream.Position = _start + _position;
            int read = _baseStream.Read(buffer, offset, count);
            _position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long newPosition;
            switch (origin)
            {
                case SeekOrigin.Begin: newPosition = offset; break;
                case SeekOrigin.Current: newPosition = _position + offset; break;
                case SeekOrigin.End: newPosition = _length + offset; break;
                default: throw new ArgumentException("Invalid seek origin", "origin");
            }
            if (newPosition < 0 || newPosition > _length) throw new IOException("Invalid seek position");
            _position = newPosition;
            return _position;
        }

        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }

    internal static class Program
    {
        private const string AppVersion = "__VZBOT_VERSION__";
        private const string BuildId = "__VZBOT_BUILD_ID__";
        private const string FooterMagic = "VZBOTSFX";
        private const string MarkerFile = ".vzbot-build";

        [STAThread]
        private static int Main(string[] args)
        {
            bool extractOnly = HasArg(args, "--extract-only");
            bool forceExtract = HasArg(args, "--force-extract");
            bool quiet = HasArg(args, "--quiet");
            Form progressForm = null;

            try
            {
                string targetDir = ResolveTargetDir();

                if (forceExtract || !IsExtracted(targetDir))
                {
                    if (!extractOnly && !quiet)
                    {
                        progressForm = CreateProgressForm();
                        progressForm.Show();
                        Application.DoEvents();
                    }
                    targetDir = ExtractPayload(targetDir, progressForm);
                }

                if (progressForm != null)
                {
                    progressForm.Close();
                    progressForm.Dispose();
                    progressForm = null;
                }

                if (extractOnly) return 0;

                string exePath = Path.Combine(targetDir, "VzBot.exe");
                if (!File.Exists(exePath))
                {
                    throw new Exception("После распаковки не найден VzBot.exe: " + exePath);
                }

                ProcessStartInfo startInfo = new ProcessStartInfo();
                startInfo.FileName = exePath;
                startInfo.WorkingDirectory = targetDir;
                startInfo.UseShellExecute = true;
                startInfo.Arguments = BuildForwardArguments(args);
                Process.Start(startInfo);
                return 0;
            }
            catch (Exception ex)
            {
                if (progressForm != null)
                {
                    try { progressForm.Close(); progressForm.Dispose(); } catch { }
                }
                if (!extractOnly)
                {
                    try
                    {
                        MessageBox.Show(
                            "Не удалось запустить VzBot Portable:\r\n\r\n" + ex.Message,
                            "VzBot Portable",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                    }
                    catch { }
                }
                return 1;
            }
        }

        private static string ResolveTargetDir()
        {
            string overrideDir = Environment.GetEnvironmentVariable("VZBOT_APP_DIR");
            if (!string.IsNullOrEmpty(overrideDir))
            {
                return Environment.ExpandEnvironmentVariables(overrideDir);
            }
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(localAppData, "VzBot", "app", AppVersion);
        }

        private static bool IsExtracted(string targetDir)
        {
            try
            {
                string markerPath = Path.Combine(targetDir, MarkerFile);
                string exePath = Path.Combine(targetDir, "VzBot.exe");
                if (!File.Exists(markerPath) || !File.Exists(exePath)) return false;
                return string.Equals(File.ReadAllText(markerPath, Encoding.ASCII).Trim(), BuildId, StringComparison.Ordinal);
            }
            catch
            {
                return false;
            }
        }

        private static bool HasArg(string[] args, string name)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static string BuildForwardArguments(string[] args)
        {
            StringBuilder builder = new StringBuilder();
            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (string.Equals(arg, "--extract-only", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(arg, "--force-extract", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(arg, "--quiet", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                if (builder.Length > 0) builder.Append(' ');
                bool needsQuotes = arg.IndexOf(' ') >= 0 || arg.IndexOf('\t') >= 0;
                if (needsQuotes) builder.Append('"').Append(arg.Replace("\"", "\\\"")).Append('"');
                else builder.Append(arg);
            }
            return builder.ToString();
        }

        private static Form CreateProgressForm()
        {
            Form form = new Form();
            form.Text = "VzBot Portable";
            form.Width = 420;
            form.Height = 130;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.TopMost = true;
            form.ShowInTaskbar = true;

            Label label = new Label();
            label.Name = "statusLabel";
            label.Dock = DockStyle.Fill;
            label.TextAlign = ContentAlignment.MiddleCenter;
            label.Text = "Первый запуск: распаковка VzBot...";
            form.Controls.Add(label);
            return form;
        }

        private static void UpdateProgress(Form form, string text)
        {
            if (form == null) return;
            try
            {
                Control[] controls = form.Controls.Find("statusLabel", true);
                if (controls.Length > 0) controls[0].Text = text;
                form.Refresh();
                Application.DoEvents();
            }
            catch { }
        }

        private static string ExtractPayload(string targetDir, Form progressForm)
        {
            string exePath = Assembly.GetExecutingAssembly().Location;
            string tempDir = targetDir + ".tmp-" + Process.GetCurrentProcess().Id + "-" + DateTime.UtcNow.Ticks.ToString();
            Directory.CreateDirectory(tempDir);

            try
            {
                using (FileStream exeStream = File.OpenRead(exePath))
                {
                    if (exeStream.Length < 16) throw new Exception("Повреждён SFX-файл");
                    exeStream.Seek(-16, SeekOrigin.End);
                    byte[] footer = new byte[16];
                    ReadExactly(exeStream, footer, 16);

                    long zipLength = BitConverter.ToInt64(footer, 0);
                    string magic = Encoding.ASCII.GetString(footer, 8, 8);
                    if (magic != FooterMagic) throw new Exception("Не найден встроенный архив VzBot");
                    if (zipLength <= 0 || zipLength > exeStream.Length - 16) throw new Exception("Некорректный размер архива");

                    long payloadOffset = exeStream.Length - 16 - zipLength;
                    using (SubStream sub = new SubStream(exeStream, payloadOffset, zipLength))
                    using (ZipArchive archive = new ZipArchive(sub, ZipArchiveMode.Read))
                    {
                        int total = archive.Entries.Count;
                        int done = 0;
                        long bytesDone = 0;
                        long bytesTotal = 0;
                        for (int i = 0; i < total; i++)
                        {
                            try { bytesTotal += archive.Entries[i].Length; } catch { }
                        }
                        DateTime lastUpdate = DateTime.MinValue;
                        string tempRoot = Path.GetFullPath(tempDir);
                        if (!tempRoot.EndsWith(Path.DirectorySeparatorChar.ToString())) tempRoot += Path.DirectorySeparatorChar;

                        foreach (ZipArchiveEntry entry in archive.Entries)
                        {
                            string entryName = entry.FullName.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
                            if (string.IsNullOrEmpty(entryName)) continue;

                            string destinationPath = Path.GetFullPath(Path.Combine(tempDir, entryName));
                            if (!destinationPath.StartsWith(tempRoot, StringComparison.OrdinalIgnoreCase))
                            {
                                throw new Exception("Недопустимый путь в архиве: " + entry.FullName);
                            }

                            bool isDirectory = entryName.EndsWith(Path.DirectorySeparatorChar.ToString());
                            if (isDirectory)
                            {
                                if (!Directory.Exists(destinationPath)) Directory.CreateDirectory(destinationPath);
                            }
                            else
                            {
                                string parentDir = Path.GetDirectoryName(destinationPath);
                                if (!string.IsNullOrEmpty(parentDir) && !Directory.Exists(parentDir)) Directory.CreateDirectory(parentDir);
                                using (Stream input = entry.Open())
                                using (FileStream output = File.Create(destinationPath))
                                {
                                    input.CopyTo(output);
                                }
                            }

                            done++;
                            bytesDone += SafeEntryLength(entry);
                            DateTime now = DateTime.UtcNow;
                            if ((now - lastUpdate).TotalMilliseconds > 150)
                            {
                                lastUpdate = now;
                                int percent = total > 0 ? (int)((long)done * 100 / total) : 0;
                                if (bytesTotal > 0)
                                {
                                    int bytePercent = (int)(bytesDone * 100 / bytesTotal);
                                    if (bytePercent > percent) percent = bytePercent;
                                    if (percent > 99) percent = 99;
                                }
                                UpdateProgress(progressForm, "Первый запуск: распаковка VzBot... " + percent + "%");
                            }
                        }
                    }
                }

                File.WriteAllText(Path.Combine(tempDir, MarkerFile), BuildId, Encoding.ASCII);
                return MoveIntoPlace(tempDir, targetDir);
            }
            catch
            {
                TryDeleteDirectory(tempDir);
                throw;
            }
        }

        private static long SafeEntryLength(ZipArchiveEntry entry)
        {
            try { return entry.Length; } catch { return 0; }
        }

        private static void ReadExactly(Stream stream, byte[] buffer, int count)
        {
            int offset = 0;
            while (offset < count)
            {
                int read = stream.Read(buffer, offset, count - offset);
                if (read <= 0) throw new IOException("Неожиданный конец файла");
                offset += read;
            }
        }

        private static string MoveIntoPlace(string tempDir, string targetDir)
        {
            string parentDir = Path.GetDirectoryName(targetDir);
            if (!string.IsNullOrEmpty(parentDir) && !Directory.Exists(parentDir)) Directory.CreateDirectory(parentDir);

            try
            {
                if (Directory.Exists(targetDir)) Directory.Delete(targetDir, true);
                Directory.Move(tempDir, targetDir);
                return targetDir;
            }
            catch
            {
                // Целевая папка может быть занята запущенным старым экземпляром — используем отдельную папку сборки
                string fallback = targetDir + "-" + BuildId;
                try
                {
                    if (IsExtracted(fallback))
                    {
                        TryDeleteDirectory(tempDir);
                        return fallback;
                    }
                    if (Directory.Exists(fallback)) Directory.Delete(fallback, true);
                    Directory.Move(tempDir, fallback);
                    return fallback;
                }
                catch
                {
                    string unique = targetDir + "-" + BuildId + "-" + DateTime.UtcNow.Ticks.ToString();
                    Directory.Move(tempDir, unique);
                    return unique;
                }
            }
        }

        private static void TryDeleteDirectory(string dir)
        {
            try
            {
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
            }
            catch { }
        }
    }
}
