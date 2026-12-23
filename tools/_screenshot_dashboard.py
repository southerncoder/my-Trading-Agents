import os
import sys
import time
from selenium import webdriver
from selenium.webdriver.edge.service import Service as EdgeService
from selenium.webdriver.edge.options import Options as EdgeOptions
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from webdriver_manager.microsoft import EdgeChromiumDriverManager

if len(sys.argv) < 2:
    raise SystemExit("Usage: python tools/_screenshot_dashboard.py <page address> [output file]")
URL = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "_dashboard.png")

options = EdgeOptions()
options.binary_location = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
options.add_argument("--window-size=1600,1400")
options.add_argument("--headless=new")
options.add_argument("--disable-cache")
options.add_argument("--incognito")
options.add_argument("--disable-gpu")
options.add_argument("--no-sandbox")

service = EdgeService(EdgeChromiumDriverManager().install())
driver = webdriver.Edge(service=service, options=options)

def full_page_screenshot(d, path):
    # Set window height to scroll height, then take screenshot.
    d.set_window_size(1600, 1000)
    d.get(URL)
    WebDriverWait(d, 20).until(
        lambda x: x.find_element(By.TAG_NAME, "main") and x.execute_script("return document.readyState") == "complete"
    )
    time.sleep(3)
    height = d.execute_script("return Math.max(document.body.scrollHeight, document.body.offsetHeight, document.documentElement.clientHeight, document.documentElement.scrollHeight, document.documentElement.offsetHeight);")
    d.set_window_size(1600, height + 40)
    time.sleep(1)
    d.save_screenshot(path)

try:
    full_page_screenshot(driver, OUT)
    print(f"Saved full-page screenshot to {OUT}")
finally:
    driver.quit()
