# One read-only walk per process. An incomplete stream is never an inventory.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

public static class VaultInventory {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        IntPtr security, uint creation, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle h, StringBuilder s, int size, uint flags);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle h, int kind, IntPtr data, int size);

    static SafeFileHandle Open(string dir) {
        // FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES, share R/W/D, OPEN_EXISTING,
        // FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT.
        return CreateFile(dir, 0x81, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
    }
    static string FinalName(SafeFileHandle h) {
        var s = new StringBuilder(4096);
        uint n = GetFinalPathNameByHandle(h, s, s.Capacity, 0);
        if (n == 0 || n >= s.Capacity) throw new IOException();
        return s.ToString().TrimEnd('\\');
    }

    static void Read(string root, string canonical, string prefix,
                     ConcurrentQueue<string> next, IntPtr buf) {
        string suffix = prefix.TrimEnd('\\');
        using (var h = Open(Path.Combine(root, suffix))) {
            // Check the opened handle, including ancestors swapped since the parent listing.
            if (h.IsInvalid || !GetFileInformationByHandleEx(h, 9, buf, 8) ||
                (Marshal.ReadInt32(buf) & 0x410) != 0x10 ||
                !String.Equals(FinalName(h), Path.Combine(canonical, suffix), StringComparison.Ordinal))
                throw new IOException();

            // FILE_FULL_DIR_INFO includes ChangeTime, unlike WIN32_FIND_DATA.
            const int capacity = 65536;
            while (GetFileInformationByHandleEx(h, 14, buf, capacity)) {
                for (int pos = 0; ; ) {
                    if (pos > capacity - 68) throw new IOException();
                    IntPtr row = IntPtr.Add(buf, pos);
                    int offset = Marshal.ReadInt32(row);
                    int attrs = Marshal.ReadInt32(row, 56);
                    int bytes = Marshal.ReadInt32(row, 60);
                    if (bytes <= 0 || bytes > capacity - pos - 68 || (bytes & 1) != 0 ||
                        (offset != 0 && (offset < 68 + bytes || (offset & 7) != 0 || offset > capacity - pos)))
                        throw new IOException();
                    string name = Marshal.PtrToStringUni(IntPtr.Add(row, 68), bytes / 2);
                    if (name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                        name.EndsWith(" ", StringComparison.Ordinal)) throw new IOException();
                    if (name[0] != '.' && (attrs & 0x400) == 0) {
                        if (name.EndsWith(".", StringComparison.Ordinal)) throw new IOException();
                        bool dir = (attrs & 16) != 0;
                        string key = prefix + name;
                        if (dir) next.Enqueue(key + "\\");
                        Console.WriteLine("{0}\t{1}\t{2}\t{3}\t{4}", dir ? "D" : "F",
                            Marshal.ReadInt64(row, 24), Marshal.ReadInt64(row, 32),
                            dir ? 0 : Marshal.ReadInt64(row, 40), key.Replace('\\', '/'));
                        System.Threading.Interlocked.Increment(ref count);
                    }
                    if (offset == 0) break;
                    pos += offset;
                }
            }
            if (Marshal.GetLastWin32Error() != 18) throw new IOException(); // ERROR_NO_MORE_FILES
        }
    }

    static int count;
    public static void Run(string root) {
        string canonical;
        using (var h = Open(root)) canonical = FinalName(h);
        var level = new ConcurrentQueue<string>();
        level.Enqueue("");
        var options = new ParallelOptions { MaxDegreeOfParallelism = 4 };
        while (!level.IsEmpty) {
            var next = new ConcurrentQueue<string>();
            Parallel.ForEach(level, options, () => Marshal.AllocHGlobal(65536),
                (dir, state, buf) => { Read(root, canonical, dir, next, buf); return buf; },
                buf => Marshal.FreeHGlobal(buf));
            level = next;
        }
        Console.WriteLine("END\t" + count);
    }
}
'@
    [VaultInventory]::Run($env:OVW_ROOT)
} catch { exit 1 }
