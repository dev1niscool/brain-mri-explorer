"""Compose the finished square film with RAEA and export two inline MP4s."""
import argparse
import json
from pathlib import Path
import subprocess
import wave

from PIL import Image


def command(*args):
    print(' '.join(map(str, args)), flush=True)
    subprocess.run(list(map(str, args)), check=True)


def encode(negative, sound, edits, name, width, height):
    target = edits/(name+'.mp4')
    # Crop both from the optically protected center. Do not bake in titles,
    # phone controls, or a transition to a particular screen size.
    command('ffmpeg', '-hide_banner', '-v', 'error', '-y', '-threads', 2,
            '-framerate', 30, '-start_number', 0, '-i', negative/'frame-%05d.png',
            '-i', sound, '-map', '0:v:0', '-map', '1:a:0',
            '-vf', f'crop={width}:{height},scale=iw:ih:out_range=tv:out_color_matrix=bt709,format=yuv420p',
            '-threads', 3, '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.0',
            '-tag:v', 'avc1', '-preset', 'slow', '-crf', '20', '-maxrate', '4M',
            '-bufsize', '3M', '-g', 30, '-colorspace', 'bt709', '-color_primaries',
            'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '160k', '-ar', 48000,
            '-map_metadata', '-1', '-bitexact', '-movflags', '+faststart', target)
    # Check both container counts and decoding. Audio must survive both edits.
    details = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', target]))
    video, audio = details['streams']
    assert video['codec_name'] == 'h264' and video['pix_fmt'] == 'yuv420p'
    assert (video['width'], video['height']) == (width, height)
    assert video['nb_frames'] == '156' and video['avg_frame_rate'] == '30/1'
    assert audio['codec_name'] == 'aac' and audio['channels'] == 2
    for item in [details['format'], video, audio]:
        assert abs(float(item['duration'])-5.2) < .002
        assert not {'creation_time','artist','comment','title','location'} & item.get('tags', {}).keys()
    raw = target.read_bytes()
    assert raw.index(b'moov') < raw.index(b'mdat')
    command('ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-threads', 2, '-i', target,
            '-f', 'null', '-')
    print(name, 'OK', len(raw), flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--reuse', action='store_true', help='Use already composited frames')
    args=p.parse_args()
    media=Path('media')
    source=media/'magnetic.wav'
    with wave.open(str(source)) as wav:
        assert wav.getnchannels()==2 and wav.getframerate()==48000 and wav.getnframes()==249600
    for folder, prefix, frames in [('scanner','dolly',range(66)),('echo','echo',range(47,134))]:
        for frame in frames:
            with Image.open(media/folder/f'{prefix}-{frame:03d}.png') as item:
                assert item.size == (1680,1680)
                item.verify()
    negative=Path('composite')
    if not args.reuse:
        command('raea', 'render', 'magnetic.tsx', '-o', negative)
    assert len(list(negative.glob('frame-*.png')))==156
    for f in range(156):
        with Image.open(negative/f'frame-{f:05d}.png') as item:
            assert item.size == (1680,1680)
            item.verify()
    edits=Path('edits')
    edits.mkdir(exist_ok=True)
    with Image.open(negative/'frame-00000.png') as first:
        first.convert('RGB').resize((960,960), Image.Resampling.LANCZOS).save(
            edits/'bore.webp', 'WEBP', quality=88, method=6)
    encode(negative, source, edits, 'portrait', 936, 1680)
    encode(negative, source, edits, 'landscape', 1680, 1048)
    print('Both cuts and poster verified', flush=True)


if __name__=='__main__':
    main()
