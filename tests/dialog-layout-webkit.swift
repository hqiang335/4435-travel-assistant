import AppKit
import WebKit
import Foundation
let args=CommandLine.arguments
let target=args[1], scriptPath=args[2], output=args[3]
let width=Double(args[4])!, height=Double(args[5])!
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let config=WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let view=WKWebView(frame:NSRect(x:0,y:0,width:width,height:height),configuration:config)
let window=NSWindow(contentRect:NSRect(x:0,y:0,width:width,height:height),styleMask:.borderless,backing:.buffered,defer:false)
window.contentView=view
window.orderBack(nil)
class Runner:NSObject,WKNavigationDelegate {
 var started=false
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  guard !started else{return};started=true
  Task{@MainActor in
   do{
    let script=try String(contentsOfFile:scriptPath,encoding:.utf8)
    let result:Any? = try await withCheckedThrowingContinuation { continuation in
     webView.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page) { result in
      switch result {
       case .success(let value): continuation.resume(returning:value)
       case .failure(let error): continuation.resume(throwing:error)
      }
     }
    }
    let text=result as? String ?? String(describing:result)
    try text.write(toFile:output+".json",atomically:true,encoding:.utf8)
    print(text)
    let image=try await webView.takeSnapshot(configuration:nil)
    if let data=image.tiffRepresentation,let bitmap=NSBitmapImageRep(data:data),let png=bitmap.representation(using:.png,properties:[:]){try png.write(to:URL(fileURLWithPath:output+".png"))}
    exit(0)
   }catch{fputs("WebKit verification failed: \(error)\n",stderr);exit(1)}
  }
 }
}
let runner=Runner();view.navigationDelegate=runner
view.load(URLRequest(url:URL(string:target)!))
DispatchQueue.main.asyncAfter(deadline:.now()+50){fputs("WebKit verification timeout\n",stderr);exit(2)}
app.run()
