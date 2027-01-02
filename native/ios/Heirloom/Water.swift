import MetalKit
import SwiftUI

/// The water behind every screen: the same moving dye the website draws
/// (cloudflare/frontend/src/loom/water/fragmentShader.ts). Change one, change
/// all three. Drawn at one pixel per point and 30 frames a second, because it
/// is soft anyway and a phone should not get warm. Still when the person, or
/// a low battery, asks for less motion.
struct Water: UIViewRepresentable {
    @Environment(\.accessibilityReduceMotion) private var still

    func makeUIView(context: Context) -> WaterView { WaterView() }
    func updateUIView(_ view: WaterView, context: Context) { view.still = still }
}

final class WaterView: MTKView, MTKViewDelegate {
    var still = false { didSet { if still != oldValue { settle() } } }

    // Compiled on the phone, once: the source is text, so no Metal compiler is needed to build the app.
    private static let gpu: (device: MTLDevice, queue: MTLCommandQueue, pipe: MTLRenderPipelineState)? = {
        guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(),
              let library = try? device.makeLibrary(source: source, options: nil) else { return nil }
        let d = MTLRenderPipelineDescriptor()
        d.vertexFunction = library.makeFunction(name: "whole")
        d.fragmentFunction = library.makeFunction(name: "water")
        d.colorAttachments[0].pixelFormat = .bgra8Unorm
        return (try? device.makeRenderPipelineState(descriptor: d)).map { (device, queue, $0) }
    }()
    /// One clock for every screen, so the water does not jump from page to page.
    private static let born = CACurrentMediaTime()
    /// The member's own answers. Empty when nobody is signed in.
    static var memories = MemoryWater() { didSet { if memories != oldValue { NotificationCenter.default.post(name: changed, object: nil) } } }
    private static let changed = Notification.Name("water-changed")
    /// A first answer arrives as light, over a few seconds.
    private static var arrived = 0.0
    /// Each current comes in by itself, so a new answer can be seen joining the rest.
    private static var came: [String: Double] = [:]
    /// The voice being played now: its current brightens and turns with it.
    static var speaking: (token: String, level: Double) = ("", 0)
    private static var said = 0.0
    static var works: Bool { gpu != nil }

    init() {
        super.init(frame: .zero, device: Self.gpu?.device)
        delegate = self
        backgroundColor = UIColor(Deep.ground)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        preferredFramesPerSecond = 30
        NotificationCenter.default.addObserver(self, selector: #selector(power), name: .NSProcessInfoPowerStateDidChange, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(power), name: Self.changed, object: nil)
        settle()
    }
    required init(coder: NSCoder) { fatalError("not from a storyboard") }

    @objc private func power() { DispatchQueue.main.async { self.settle() } }
    override func didMoveToWindow() { super.didMoveToWindow(); contentScaleFactor = 1; settle() }

    private var quiet: Bool { still || ProcessInfo.processInfo.isLowPowerModeEnabled }
    private func settle() {
        enableSetNeedsDisplay = quiet
        isPaused = quiet || window == nil || Self.gpu == nil
        if quiet { setNeedsDisplay() }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) { if quiet { setNeedsDisplay() } }
    func draw(in view: MTKView) {
        guard let gpu = Self.gpu, let pass = currentRenderPassDescriptor, let drawable = currentDrawable,
              let buffer = gpu.queue.makeCommandBuffer(), let pen = buffer.makeRenderCommandEncoder(descriptor: pass) else { return }
        Self.paint(pen, gpu.pipe, size: drawableSize, seconds: quiet ? 8 : CACurrentMediaTime() - Self.born + 8, quiet: quiet)
        pen.endEncoding()
        buffer.present(drawable)
        buffer.commit()
    }

    /// `bare`: every current fully in and no veil, for a picture and not for reading over.
    private static func paint(_ pen: MTLRenderCommandEncoder, _ pipe: MTLRenderPipelineState, size: CGSize, seconds: Double, quiet: Bool, bare: Bool = false) {
        var facts = SIMD4<Float>(Float(size.width), Float(size.height), Float(seconds), bare ? 1 : 0)
        pen.setRenderPipelineState(pipe)
        pen.setFragmentBytes(&facts, length: MemoryLayout.size(ofValue: facts), index: 0)
        let w = memories, whole = bare || quiet
        if !bare {
            arrived = quiet ? 1 : arrived + ((w.currents.isEmpty ? 0 : 1) - arrived) * 0.024
            said += (speaking.level - said) * 0.3
        }
        var more = SIMD4<Float>(Float(w.seed.x), Float(w.seed.y), Float(w.full * (bare ? 1 : arrived)), 0)
        var cur = [SIMD4<Float>](repeating: .zero, count: MemoryWater.limit), tone = cur
        for (i, c) in w.currents.enumerated() {
            var a = 1.0
            if !whole {
                let was = came[c.token] ?? 0
                a = was + (1 - was) * (c.fresh ? 0.008 : 0.024)
                came[c.token] = a
            }
            // ponytail: a voice older than the newest eight has no current to light.
            let voice = !bare && c.token == speaking.token ? said * 0.9 : 0
            cur[i] = [Float(c.x), Float(c.y), Float(c.swirl * a), Float(bare ? 1 : (MemoryWater.breath(c, seconds) + voice) * a)] // a picture shows every voice at its fullest
            tone[i] = SIMD4(SIMD3<Float>(c.colour * a), 0)
        }
        pen.setFragmentBytes(&more, length: 16, index: 1)
        pen.setFragmentBytes(&cur, length: 16 * cur.count, index: 2)
        pen.setFragmentBytes(&tone, length: 16 * tone.count, index: 3)
        pen.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
    }

    /// The member's water as it is today, kept still: the plate a book opens with. Nil with no answers.
    static func picture(width: Int = 900, height: Int = 600) -> UIImage? {
        guard let gpu, !memories.currents.isEmpty else { return nil }
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
        d.usage = [.renderTarget]
        d.storageMode = .shared
        let pass = MTLRenderPassDescriptor()
        guard let texture = gpu.device.makeTexture(descriptor: d), let buffer = gpu.queue.makeCommandBuffer() else { return nil }
        pass.colorAttachments[0].texture = texture
        pass.colorAttachments[0].loadAction = .dontCare
        pass.colorAttachments[0].storeAction = .store
        guard let pen = buffer.makeRenderCommandEncoder(descriptor: pass) else { return nil }
        paint(pen, gpu.pipe, size: CGSize(width: width, height: height), seconds: 8, quiet: true, bare: true)
        pen.endEncoding()
        buffer.commit()
        buffer.waitUntilCompleted()
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        texture.getBytes(&bytes, bytesPerRow: width * 4, from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
        let info = CGBitmapInfo(rawValue: CGImageByteOrderInfo.order32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue)
        guard let data = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: info, provider: data, decode: nil,
                                  shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        return UIImage(cgImage: image)
    }

    private static let source = """
    #include <metal_stdlib>
    using namespace metal;
    vertex float4 whole(uint i [[vertex_id]]) { return float4(i == 1 ? 3.0 : -1.0, i == 2 ? 3.0 : -1.0, 0.0, 1.0); }
    static float hash(float2 p) { p = fract(p*float2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    static float noise(float2 p) {
        float2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+float2(1,0)),f.x), mix(hash(i+float2(0,1)),hash(i+float2(1,1)),f.x), f.y);
    }
    static float fbm(float2 p) {
        float v = 0.0, a = 0.5; float2x2 m = float2x2(float2(1.6,1.2), float2(-1.2,1.6));
        for (int i = 0; i < 6; i++) { v += a*noise(p); p = m*p; a *= 0.5; }
        return v;
    }
    fragment float4 water(float4 here [[position]], constant float4 &facts [[buffer(0)]], constant float4 &more [[buffer(1)]],
                          constant float4 *cur [[buffer(2)]], constant float4 *tone [[buffer(3)]]) {
        float2 uv = float2(here.x/facts.x, 1.0 - here.y/facts.y);
        float2 p = float2(uv.x*facts.x/facts.y, uv.y);
        float d = 1.0 - uv.y, t = facts.z*0.045;
        float2 s = p; float3 glow = float3(0.0); float lit = 0.0;
        for (int i = 0; i < 8; i++) {
            float4 m = cur[i];
            if (m.z == 0.0) continue;
            float2 at = float2(m.x*(facts.x/facts.y), m.y), v = s - at;
            float g = exp(-dot(v,v)*14.0/max((facts.x/facts.y), 0.45));
            float an = m.z*g*(0.85 + 0.3*m.w), cs = cos(an), sn = sin(an);
            s = at + float2(cs*v.x - sn*v.y, sn*v.x + cs*v.y);
            float w = g*(0.30 + 0.70*m.w);
            glow += tone[i].xyz*w; lit += w;
        }
        s += more.xy;
        float2 q = float2(fbm(s*1.6 + float2(0.0,-t)), fbm(s*1.6 + float2(5.2,1.3) - float2(0.0,t)));
        float2 r = float2(fbm(s*1.6 + 3.2*q + float2(1.7,9.2)), fbm(s*1.6 + 3.2*q + float2(8.3,2.8)));
        float dens = smoothstep(0.30, 0.92, fbm(s*1.9 + 3.6*r - float2(0.0,t*1.4)));
        float ramp = clamp(d + (r.x-0.5)*0.22 + (q.y-0.5)*0.10, 0.0, 1.0);
        float3 woad = float3(0.32,0.54,0.60), iron = float3(0.30,0.40,0.45), indigo = float3(0.15,0.27,0.43);
        float3 col = ramp < 0.42 ? mix(woad, iron, smoothstep(0.20,0.42,ramp)) : mix(iron, indigo, smoothstep(0.62,0.82,ramp));
        col = mix(col, glow/max(lit,0.001)*0.62, min(lit*1.6,1.0)*0.85);
        float3 c = mix(float3(0.026,0.066,0.090), col*2.0, dens*mix(1.05, 1.42, sqrt(max(uv.y,0.0))));
        c += glow * dens * 0.16;
        float caust = pow(max(fbm(float2(p.x*9.0 + t*2.2, p.y*3.0 - t)), 0.0), 2.0);
        c += float3(0.55,0.80,0.70) * caust * smoothstep(0.0,0.42,uv.y) * 0.17;
        c *= mix(0.92, 0.78, d) * smoothstep(1.45, 0.30, length(uv-0.5));
        c = (pow(max(c,0.0), float3(0.92))-0.5)*1.14 + 0.5;
        float own = min(more.z*7.0, 1.0);
        float3 grey = float3(0.299,0.587,0.114);
        c = max(mix(float3(dot(c, grey)), c, mix(1.12, 1.38, own)), 0.0);
        c /= 1.0 + own*2.1*max(dot(c, grey) - 0.20, 0.0); // folded by brightness, so the colour survives
        // The veil that keeps words readable: heaviest behind the text and under the clock.
    float veil = mix(mix(0.74, 0.58, own), mix(0.50, 0.24, own), smoothstep(0.35, 0.95, length((uv - float2(0.5,0.62)) * float2(1.0,1.1))));
        veil = mix(veil, 1.0, smoothstep(0.86, 1.0, uv.y)) * (1.0 - facts.w);
        c = mix(c, float3(0.027,0.051,0.078), veil);
        c = min(c, float3(0.122, 0.227, 0.290)); // never lighter than #1f3a4a, so #ccc3b2 keeps 6.8:1
        return float4(c, 1.0);
    }
    """
}
