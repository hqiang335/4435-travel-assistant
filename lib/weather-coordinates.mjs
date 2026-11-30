// GCJ-02 -> WGS-84, adapted from wandergis/coordtransform (MIT).
// https://github.com/wandergis/coordtransform
// Copyright (c) 2015 记忆的残骸
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
export function gcjToWgs(lng, lat) {
  if (!(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55)) return [lng, lat];
  const x = lng - 105, y = lat - 35, pi = Math.PI, a = 6378245, e = 0.00669342162296594323;
  const wave = (n, p, q) => (p * Math.sin(n * pi) + q * Math.sin(n / 3 * pi)) * 2 / 3;
  const common = (20 * Math.sin(6 * x * pi) + 20 * Math.sin(2 * x * pi)) * 2 / 3;
  let dy = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*Math.sqrt(Math.abs(x)) + common + wave(y,20,40) + (160*Math.sin(y/12*pi)+320*Math.sin(y*pi/30))*2/3;
  let dx = 300 + x + 2*y + .1*x*x + .1*x*y + .1*Math.sqrt(Math.abs(x)) + common + wave(x,20,40) + (150*Math.sin(x/12*pi)+300*Math.sin(x/30*pi))*2/3;
  const rad = lat / 180 * pi, magic = 1-e*Math.sin(rad)**2;
  dy = dy*180 / ((a*(1-e))/(magic*Math.sqrt(magic))*pi);
  dx = dx*180 / (a/Math.sqrt(magic)*Math.cos(rad)*pi);
  return [lng-dx, lat-dy];
}
