import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {delimiter,isAbsolute,join} from 'node:path';
import {statSync} from 'node:fs';
const run=promisify(execFile);

// The supervisor joins the job before creating any project process. Its only
// job handle is non-inheritable. Timeout and abort therefore kill the tree.
const supervisor=String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;
public static class FsJob {
 [StructLayout(LayoutKind.Sequential)] struct Basic {
  public long processTime,jobTime;
  public uint flags;
  public UIntPtr minimum,maximum;
  public uint processes;
  public UIntPtr affinity;
  public uint priority,scheduling;
 }
 [StructLayout(LayoutKind.Sequential)] struct Limits {
  public Basic basic;
  public ulong read,write,other,bytesRead,bytesWritten,bytesOther;
  public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
 }
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attr,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr h,int info,ref Limits x,int n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 public static void Begin(){
  var h=CreateJobObject(IntPtr.Zero,null);
  var x=new Limits();
  x.basic.flags=0x2000|0x8;
  x.basic.processes=64;
  if(h==IntPtr.Zero || !SetInformationJobObject(h,9,ref x,Marshal.SizeOf(x)) || !AssignProcessToJobObject(h,GetCurrentProcess()))
   throw new Win32Exception(Marshal.GetLastWin32Error());
 }
}
'@
[FsJob]::Begin()
$launch=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:FSATG_LAUNCH)) | ConvertFrom-Json
[Environment]::SetEnvironmentVariable('FSATG_LAUNCH',$null)
$start=New-Object Diagnostics.ProcessStartInfo
$start.FileName=$launch.file
$start.Arguments=$launch.args
$start.WorkingDirectory=$launch.cwd
$start.UseShellExecute=$false
$start.CreateNoWindow=$true
$start.RedirectStandardOutput=$true
$start.RedirectStandardError=$true
$start.RedirectStandardInput=$true
$p=[Diagnostics.Process]::Start($start)
$p.StandardInput.Close()
$out=$p.StandardOutput.BaseStream.CopyToAsync([Console]::OpenStandardOutput())
$err=$p.StandardError.BaseStream.CopyToAsync([Console]::OpenStandardError())
$p.WaitForExit()
[void][Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($out,$err),500)
exit $p.ExitCode
`;
function quote(value){
 return '"'+String(value).replace(/(\\*)"/g,'$1$1\\"').replace(/(\\+)$/,'$1$1')+'"';
}
export function runProjectProcess(program,args,options){
 if(process.platform!=='win32')return run(program,args,options);
 const file=isAbsolute(program)?program:program==='node'?process.execPath:
  process.env.PATH.split(delimiter).filter(isAbsolute).map(dir=>join(dir,program+(/\.exe$/i.test(program)?'':'.exe'))).find(p=>statSync(p,{throwIfNoEntry:false})?.isFile());
 if(!file)throw Error('Programme absent du PATH · '+program);
 const launch=Buffer.from(JSON.stringify({file,args:args.map(quote).join(' '),cwd:options.cwd})).toString('base64');
 const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 return run(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',supervisor],{...options,
   env:{...options.env,FSATG_LAUNCH:launch}});
}
