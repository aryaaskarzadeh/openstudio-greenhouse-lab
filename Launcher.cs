using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
class Launcher {
 [STAThread] static void Main(){
  string root=AppDomain.CurrentDomain.BaseDirectory;
  string runtime=Path.Combine(root,"runtime","pythonw.exe");
  if(!File.Exists(runtime)){MessageBox.Show("Extract the complete Windows ZIP first. The runtime folder must remain beside this program.","OpenStudio Greenhouse Lab");return;}
  try{Process.Start(new ProcessStartInfo(runtime,"\""+Path.Combine(root,"app.py")+"\""){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true});}
  catch(Exception e){MessageBox.Show(e.Message,"OpenStudio Greenhouse Lab");}
 }
}
