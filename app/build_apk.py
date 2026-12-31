"""Builds the Android app: app/build/SignalOfficer.apk

    python app/build_apk.py        (run from the project folder)

Needs the Android SDK (build-tools 36 and platform android-34) and a JDK 11 or newer (JAVA_HOME). No Gradle.
Only ever cleans its own app/build folder."""
import glob, os, secrets, shutil, string, subprocess, sys, zipfile

APP = os.path.dirname(os.path.abspath(__file__))
SDK = os.environ.get('ANDROID_SDK_ROOT') or os.path.join(os.environ['LOCALAPPDATA'], 'Android', 'Sdk')
BT = os.path.join(SDK, 'build-tools', '36.0.0')
AJAR = os.path.join(SDK, 'platforms', 'android-34', 'android.jar')
JBIN = os.path.join(os.environ['JAVA_HOME'].rstrip('\\/'), 'bin')
SRC = os.path.join(APP, 'android'); OUT = os.path.join(APP, 'build')
KS = os.path.join(APP, 'keystore', 'signal-officer.jks'); KP = os.path.join(APP, 'keystore', 'password.txt')
APK = os.path.join(OUT, 'SignalOfficer.apk')

def run(*cmd, quiet=False):
    r = subprocess.run(list(cmd), capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit('FAILED: %s\n%s\n%s' % (' '.join(cmd[:3]), r.stdout, r.stderr))
    if not quiet and r.stdout.strip(): print(r.stdout.strip())
    return r.stdout

run(sys.executable, os.path.join(APP, 'build_www.py'))
run(sys.executable, os.path.join(APP, 'make_icon.py'))
if os.path.isdir(OUT): shutil.rmtree(OUT)
for d in ('gen', 'classes', 'dex', 'res'): os.makedirs(os.path.join(OUT, d))
os.makedirs(os.path.dirname(KS), exist_ok=True)

# the key that signs the app: made once and kept, because Android only installs an update signed with the same key
if not os.path.exists(KS):
    pw = ''.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(24))
    open(KP, 'w').write(pw)
    run(os.path.join(JBIN, 'keytool'), '-genkeypair', '-keystore', KS, '-storetype', 'PKCS12', '-alias', 'signal', '-keyalg', 'RSA',
        '-keysize', '2048', '-validity', '10950', '-storepass', pw, '-keypass', pw, '-dname', 'CN=Signal Officer', quiet=True)

unaligned = os.path.join(OUT, 'unaligned.apk'); aligned = os.path.join(OUT, 'aligned.apk')
run(os.path.join(BT, 'aapt2'), 'compile', '--dir', os.path.join(SRC, 'res'), '-o', os.path.join(OUT, 'res', 'res.zip'))
run(os.path.join(BT, 'aapt2'), 'link', '-o', unaligned, '-I', AJAR, '--manifest', os.path.join(SRC, 'AndroidManifest.xml'),
    '--java', os.path.join(OUT, 'gen'), '-A', os.path.join(APP, 'www'), os.path.join(OUT, 'res', 'res.zip'))
java = glob.glob(os.path.join(SRC, 'java', '**', '*.java'), recursive=True) + glob.glob(os.path.join(OUT, 'gen', '**', '*.java'), recursive=True)
run(os.path.join(JBIN, 'javac'), '-nowarn', '-Xlint:-options', '-source', '8', '-target', '8', '-bootclasspath', AJAR, '-d', os.path.join(OUT, 'classes'), *java, quiet=True)
classes = glob.glob(os.path.join(OUT, 'classes', '**', '*.class'), recursive=True)
assert any(c.endswith('MainActivity.class') for c in classes)
run(os.path.join(JBIN, 'java'), '-cp', os.path.join(BT, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--min-api', '26', '--lib', AJAR,
    '--output', os.path.join(OUT, 'dex'), *classes, quiet=True)
with zipfile.ZipFile(unaligned, 'a', zipfile.ZIP_DEFLATED) as z: z.write(os.path.join(OUT, 'dex', 'classes.dex'), 'classes.dex')
run(os.path.join(BT, 'zipalign'), '-f', '-p', '4', unaligned, aligned)
run(os.path.join(JBIN, 'java'), '-jar', os.path.join(BT, 'lib', 'apksigner.jar'), 'sign', '--ks', KS, '--ks-key-alias', 'signal',
    '--ks-pass', 'file:' + KP, '--min-sdk-version', '26', '--out', APK, aligned)
os.remove(unaligned); os.remove(aligned)
print(run(os.path.join(JBIN, 'java'), '-jar', os.path.join(BT, 'lib', 'apksigner.jar'), 'verify', '--verbose', '--min-sdk-version', '26', APK, quiet=True).strip())
print(run(os.path.join(BT, 'aapt2'), 'dump', 'badging', APK, quiet=True).splitlines()[0])
with zipfile.ZipFile(APK) as z:
    names = z.namelist()
    assert 'classes.dex' in names and 'assets/index.html' in names and 'assets/lib/three.module.js' in names, 'the app is missing a file'
    print('files in app: %d' % len(names))
print('%d bytes  %s' % (os.path.getsize(APK), APK))
